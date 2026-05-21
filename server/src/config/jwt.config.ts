import { registerAs } from '@nestjs/config';

export default registerAs('jwt', () => ({
  secret: (() => {
    const s = process.env.JWT_SECRET;
    if (!s) throw new Error('JWT_SECRET env var must be set');
    return s;
  })(),
  accessExpiry: process.env.JWT_ACCESS_EXPIRY || '15m',
  refreshExpiry: process.env.JWT_REFRESH_EXPIRY || '7d',
}));
