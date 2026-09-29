import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import {
  REFRESH_COOKIE_NAME,
  buildRefreshCookieOptions,
  resolveRefreshToken,
  resolveSameSite,
} from './auth-cookie';

const req = (cookies: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  ({ cookies, headers }) as unknown as Request;

describe('auth-cookie', () => {
  describe('resolveSameSite', () => {
    it('defaults to none in production and lax elsewhere', () => {
      expect(resolveSameSite({ NODE_ENV: 'production' })).toBe('none');
      expect(resolveSameSite({ NODE_ENV: 'development' })).toBe('lax');
    });

    it('honours a valid COOKIE_SAMESITE and ignores junk', () => {
      expect(resolveSameSite({ NODE_ENV: 'production', COOKIE_SAMESITE: 'Strict' })).toBe('strict');
      expect(resolveSameSite({ NODE_ENV: 'production', COOKIE_SAMESITE: 'bogus' })).toBe('none');
    });
  });

  describe('buildRefreshCookieOptions', () => {
    it('is httpOnly, scoped to /api/auth and Secure whenever SameSite=None', () => {
      const opts = buildRefreshCookieOptions(new Date(Date.now() + 60_000), { NODE_ENV: 'development', COOKIE_SAMESITE: 'none' });
      expect(opts).toMatchObject({ httpOnly: true, path: '/api/auth', sameSite: 'none', secure: true });
      expect(opts.maxAge).toBeGreaterThan(0);
      expect(opts.maxAge).toBeLessThanOrEqual(60_000);
    });

    it('is not Secure for lax cookies in development (plain http localhost)', () => {
      expect(buildRefreshCookieOptions(undefined, { NODE_ENV: 'development' })).toMatchObject({ secure: false, sameSite: 'lax' });
    });

    it('is always Secure in production', () => {
      expect(buildRefreshCookieOptions(undefined, { NODE_ENV: 'production', COOKIE_SAMESITE: 'lax' }).secure).toBe(true);
    });
  });

  describe('resolveRefreshToken', () => {
    it('prefers the body token without requiring the CSRF header (mobile app)', () => {
      expect(resolveRefreshToken(req({ [REFRESH_COOKIE_NAME]: 'cookie' }), 'body')).toBe('body');
    });

    it('accepts the cookie token only with the CSRF header', () => {
      const withHeader = req({ [REFRESH_COOKIE_NAME]: 'cookie' }, { 'x-requested-with': 'recovantage' });
      expect(resolveRefreshToken(withHeader, undefined)).toBe('cookie');
      expect(() => resolveRefreshToken(req({ [REFRESH_COOKIE_NAME]: 'cookie' }), undefined)).toThrow(ForbiddenException);
    });

    it('returns undefined when neither is present', () => {
      expect(resolveRefreshToken(req(), undefined)).toBeUndefined();
    });
  });
});
