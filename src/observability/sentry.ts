import * as Sentry from '@sentry/react';
import { scrubBreadcrumb, scrubEvent } from './scrub';

/**
 * Frontend error monitoring. Entirely env-gated: without VITE_SENTRY_DSN, Sentry.init is never
 * called, so nothing is sent anywhere (Sentry.ErrorBoundary still works as a plain boundary).
 *
 *   VITE_SENTRY_DSN                  enable reporting (unset = off)
 *   VITE_SENTRY_ENVIRONMENT          defaults to Vite's MODE ("production" for builds)
 *   VITE_SENTRY_RELEASE              optional release name, e.g. the git SHA
 *   VITE_SENTRY_TRACES_SAMPLE_RATE   0..1, defaults to 0 (no performance tracing)
 *
 * No session replay: replays record the DOM, which is full of debtor PII.
 */

type Env = Record<string, string | boolean | undefined>;

export function parseSampleRate(raw: unknown): number {
  if (typeof raw !== 'string' || raw.trim() === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0;
}

/** Pure: the init options for a given Vite env, or null when Sentry must stay off. */
export function buildSentryOptions(env: Env): Sentry.BrowserOptions | null {
  const dsn = typeof env.VITE_SENTRY_DSN === 'string' ? env.VITE_SENTRY_DSN.trim() : '';
  if (!dsn) return null;
  const tracesSampleRate = parseSampleRate(env.VITE_SENTRY_TRACES_SAMPLE_RATE);
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    dsn,
    environment: str(env.VITE_SENTRY_ENVIRONMENT) ?? str(env.MODE) ?? 'production',
    release: str(env.VITE_SENTRY_RELEASE),
    integrations: tracesSampleRate > 0 ? [Sentry.browserTracingIntegration()] : [],
    tracesSampleRate: tracesSampleRate > 0 ? tracesSampleRate : undefined,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ['user-agent'] }, response: false },
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      genAI: { inputs: false, outputs: false },
      graphQL: { document: false, variables: false },
    },
    beforeSend: event => scrubEvent(event),
    beforeSendTransaction: event => scrubEvent(event),
    beforeBreadcrumb: breadcrumb => scrubBreadcrumb(breadcrumb),
  };
}

let enabled = false;

/** Call once in index.tsx, before the first render. */
export function initSentry(env: Env = import.meta.env): boolean {
  const options = buildSentryOptions(env);
  if (!options) return false;
  Sentry.init(options);
  enabled = true;
  return true;
}

export interface SentryUser {
  id: string;
  role: string;
}

/** Only {id, role} — never name or email. Pass null on logout. */
export function setSentryUser(user: SentryUser | null): void {
  if (!enabled) return;
  Sentry.setUser(user ? { id: user.id, role: user.role } : null);
}
