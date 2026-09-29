import { ForbiddenException } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';

/** Name of the httpOnly cookie that carries the refresh token for the web client. */
export const REFRESH_COOKIE_NAME = 'rv_refresh';

/** Cookie is only ever sent to the auth endpoints, never to the rest of the API. */
export const REFRESH_COOKIE_PATH = '/api/auth';

/**
 * CSRF guard for the cookie-authenticated endpoints (/api/auth/refresh, /api/auth/logout).
 * A cross-site <form> or simple request cannot set a custom header; a cross-site fetch() that
 * sets it triggers a CORS preflight, which only the explicit origin allowlist in main.ts passes.
 */
export const CSRF_HEADER_NAME = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'recovantage';

type SameSite = 'lax' | 'strict' | 'none';

export function resolveSameSite(env: NodeJS.ProcessEnv = process.env): SameSite {
  const raw = (env.COOKIE_SAMESITE || '').trim().toLowerCase();
  if (raw === 'lax' || raw === 'strict' || raw === 'none') return raw;
  // Frontend (Vercel) and API (tunnel) are different sites in production, so the cookie
  // must be SameSite=None there; in local dev localhost:5173 -> localhost:3000 is same-site.
  return env.NODE_ENV === 'production' ? 'none' : 'lax';
}

export function buildRefreshCookieOptions(
  expiresAt?: Date,
  env: NodeJS.ProcessEnv = process.env,
): CookieOptions {
  const sameSite = resolveSameSite(env);
  const options: CookieOptions = {
    httpOnly: true,
    // Browsers reject SameSite=None cookies that are not Secure.
    secure: env.NODE_ENV === 'production' || sameSite === 'none',
    sameSite,
    path: REFRESH_COOKIE_PATH,
  };
  if (expiresAt) {
    options.maxAge = Math.max(0, expiresAt.getTime() - Date.now());
  }
  return options;
}

export function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE_NAME, token, buildRefreshCookieOptions(expiresAt));
}

export function clearRefreshCookie(res: Response): void {
  // clearCookie must use the same path/sameSite/secure attributes or the browser keeps it.
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions());
}

export function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value ? value : undefined;
}

/** True when the request comes from the web client (it always sends the CSRF header). */
export function hasCsrfHeader(req: Request): boolean {
  return req.headers[CSRF_HEADER_NAME] === CSRF_HEADER_VALUE;
}

export function assertCsrfHeader(req: Request): void {
  if (!hasCsrfHeader(req)) {
    throw new ForbiddenException('Missing CSRF header');
  }
}

/**
 * Picks the refresh token for /refresh and /logout.
 * - Body token (mobile app, legacy clients): no CSRF risk, an attacker cannot know it.
 *   Deprecated for the web client; kept for one release for mobile/.
 * - Cookie token (web client): requires the CSRF header.
 * Body wins so a native client whose HTTP stack stored the cookie is not rejected for
 * lacking the CSRF header.
 */
export function resolveRefreshToken(req: Request, bodyToken: unknown): string | undefined {
  if (typeof bodyToken === 'string' && bodyToken) return bodyToken;
  const cookieToken = readRefreshCookie(req);
  if (!cookieToken) return undefined;
  assertCsrfHeader(req);
  return cookieToken;
}
