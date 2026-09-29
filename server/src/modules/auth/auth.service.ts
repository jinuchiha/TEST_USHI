import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { UsersService } from '../users/users.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { LoginLockout } from './login-lockout';

@Injectable()
export class AuthService {
  private readonly lockout = new LoginLockout();

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private configService: ConfigService,
    @InjectRepository(RefreshToken)
    private refreshTokenRepo: Repository<RefreshToken>,
  ) {}

  async validateUser(email: string, password: string) {
    const lockedMs = this.lockout.lockedFor(email);
    if (lockedMs > 0) {
      throw new UnauthorizedException(`Too many failed attempts. Try again in ${Math.ceil(lockedMs / 60_000)} min.`);
    }

    const user = await this.usersService.findByEmail(email);
    // Unknown emails count too, so the lockout does not reveal which accounts exist.
    if (!user || !user.isActive) {
      this.lockout.recordFailure(email);
      return null;
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      this.lockout.recordFailure(email);
      return null;
    }
    this.lockout.recordSuccess(email);

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      agentCode: user.agentCode,
      target: user.target,
      dailyTarget: user.dailyTarget,
    };
  }

  async login(user: any) {
    const payload = { sub: user.id, role: user.role, name: user.name };
    const accessToken = this.jwtService.sign(payload);

    const tokenId = uuidv4();
    const refreshToken = this.jwtService.sign(
      { sub: user.id, tokenId },
      { expiresIn: (this.configService.get<string>('jwt.refreshExpiry') || '7d') as any },
    );
    // Derive the DB expiry from the JWT itself so it always matches JWT_REFRESH_EXPIRY
    // (previously hardcoded to 7 days) and the cookie maxAge set by the controller.
    const expiresAt = this.getRefreshTokenExpiry(refreshToken);

    await this.refreshTokenRepo.save(
      this.refreshTokenRepo.create({ userId: user.id, tokenId, expiresAt }),
    );

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        agentCode: user.agentCode,
        target: user.target,
        dailyTarget: user.dailyTarget,
      },
    };
  }

  async refresh(refreshToken: string) {
    let decoded: any;
    try {
      decoded = this.jwtService.verify(refreshToken);
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const stored = await this.refreshTokenRepo.findOne({
      where: { tokenId: decoded.tokenId, revoked: false },
    });

    if (!stored || stored.userId !== decoded.sub || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    await this.refreshTokenRepo.update({ id: stored.id }, { revoked: true });

    const user = await this.usersService.findById(decoded.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    return this.login({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      agentCode: user.agentCode,
      target: user.target,
      dailyTarget: user.dailyTarget,
    });
  }

  async logout(refreshToken: string | undefined) {
    if (!refreshToken) return;
    try {
      const decoded = this.jwtService.verify(refreshToken);
      await this.refreshTokenRepo.update(
        { tokenId: decoded.tokenId },
        { revoked: true },
      );
    } catch {
      // Token already invalid — no-op
    }
  }

  /** Expiry of a refresh token signed by this service (from its `exp` claim). */
  getRefreshTokenExpiry(refreshToken: string): Date {
    const decoded = this.jwtService.decode<{ exp?: number } | null>(refreshToken);
    if (decoded?.exp) return new Date(decoded.exp * 1000);
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + 7);
    return fallback;
  }

  async pruneExpiredTokens(): Promise<void> {
    await this.refreshTokenRepo.delete({ expiresAt: LessThan(new Date()) });
  }
}
