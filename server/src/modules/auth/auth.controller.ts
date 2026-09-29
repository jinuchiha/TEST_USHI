import {
  Controller,
  Post,
  Body,
  UseGuards,
  Get,
  Req,
  Res,
  HttpCode,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  clearRefreshCookie,
  hasCsrfHeader,
  resolveRefreshToken,
  setRefreshCookie,
} from './auth-cookie';

type AuthResult = Awaited<ReturnType<AuthService['login']>>;

@ApiTags('Auth')
@Controller('api/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  /**
   * Sets the rotated refresh token as an httpOnly cookie. For the web client (identified by the
   * CSRF header) the token is also stripped from the JSON body so page JS never sees it.
   * Other clients (mobile app) still get `refreshToken` in the body — deprecated, one release.
   */
  private respondWithTokens(req: Request, res: Response, result: AuthResult) {
    setRefreshCookie(res, result.refreshToken, this.authService.getRefreshTokenExpiry(result.refreshToken));
    if (hasCsrfHeader(req)) {
      const { refreshToken: _omit, ...webBody } = result;
      return webBody;
    }
    return result;
  }

  @Post('login')
  @HttpCode(200)
  // Per IP, generous enough for a whole office behind one NAT at shift start.
  // Brute force per account is stopped by LoginLockout (5 failures -> 15 min lock).
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(AuthGuard('local'))
  @ApiOperation({ summary: 'Login with email and password' })
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() _loginDto: LoginDto,
  ) {
    const result = await this.authService.login(req.user);
    return this.respondWithTokens(req, res, result);
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiHeader({ name: CSRF_HEADER_NAME, required: false, description: `Required ("${CSRF_HEADER_VALUE}") when the refresh token comes from the cookie` })
  @ApiOperation({ summary: 'Refresh access token (httpOnly cookie, or refreshToken in body — deprecated)' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('refreshToken') bodyToken?: string,
  ) {
    const refreshToken = resolveRefreshToken(req, bodyToken);
    if (!refreshToken) throw new UnauthorizedException('No refresh token');
    try {
      const result = await this.authService.refresh(refreshToken);
      return this.respondWithTokens(req, res, result);
    } catch (err) {
      // Revoked/expired/invalid: drop the dead cookie so the browser stops sending it.
      clearRefreshCookie(res);
      throw err;
    }
  }

  /**
   * No JwtAuthGuard: possession of the refresh token is the credential, and an expired access
   * token must not prevent the user from logging out (clearing the cookie).
   */
  @Post('logout')
  @HttpCode(200)
  @ApiHeader({ name: CSRF_HEADER_NAME, required: false, description: `Required ("${CSRF_HEADER_VALUE}") when the refresh token comes from the cookie` })
  @ApiOperation({ summary: 'Logout, revoke the refresh token and clear the cookie' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('refreshToken') bodyToken?: string,
  ) {
    const refreshToken = resolveRefreshToken(req, bodyToken);
    await this.authService.logout(refreshToken);
    clearRefreshCookie(res);
    return { message: 'Logged out successfully' };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  async getProfile(@CurrentUser() user: unknown) {
    return { data: user };
  }
}
