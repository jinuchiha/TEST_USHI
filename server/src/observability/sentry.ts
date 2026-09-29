import * as Sentry from '@sentry/node';
import { readFileSync } from 'fs';
import { join } from 'path';
import { scrubBreadcrumb, scrubEvent } from './scrub';

/**
 * Error monitoring. Entirely env-gated: without SENTRY_DSN, init is never called, so the SDK
 * makes no network calls and captureServerError is a no-op.
 *
 *   SENTRY_DSN                  enable reporting (unset = off)
 *   SENTRY_ENVIRONMENT          defaults to NODE_ENV, else "development"
 *   SENTRY_RELEASE              defaults to "debt-recovery-crm-server@<package.json version>"
 *   SENTRY_TRACES_SAMPLE_RATE   0..1, defaults to 0 (no performance tracing)
 */

type Env = Record<string, string | undefined>;

export function parseSampleRate(raw: string | undefined): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0;
}

function packageRelease(): string | undefined {
  try {
    // src/observability or dist/observability -> server/package.json
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as { name?: string; version?: string };
    return pkg.name && pkg.version ? `${pkg.name}@${pkg.version}` : undefined;
  } catch {
    return undefined;
  }
}

/** Pure: the init options for a given environment, or null when Sentry must stay off. */
export function buildSentryOptions(env: Env): Sentry.NodeOptions | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  const tracesSampleRate = parseSampleRate(env.SENTRY_TRACES_SAMPLE_RATE);
  return {
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || 'development',
    release: env.SENTRY_RELEASE || packageRelease(),
    // Leaving it undefined (rather than 0) skips span recording entirely when tracing is off.
    tracesSampleRate: tracesSampleRate > 0 ? tracesSampleRate : undefined,
    // SDK v10+ replaced sendDefaultPii with dataCollection: collect nothing optional.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ['user-agent'] }, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      genAI: { inputs: false, outputs: false },
      graphQL: { document: false, variables: false },
    },
    includeServerName: false,
    beforeSend: event => scrubEvent(event),
    beforeSendTransaction: event => scrubEvent(event),
    beforeBreadcrumb: breadcrumb => scrubBreadcrumb(breadcrumb),
  };
}

let enabled = false;

/** Call once, before anything else is imported (see instrument.ts). Returns whether Sentry is on. `overrides` is for tests (e.g. a fake transport). */
export function initSentry(env: Env = process.env, overrides: Partial<Sentry.NodeOptions> = {}): boolean {
  const options = buildSentryOptions(env);
  if (!options) return false;
  Sentry.init({ ...options, ...overrides });
  enabled = true;
  return true;
}

export function isSentryEnabled(): boolean {
  return enabled;
}

export interface ErrorContext {
  userId?: string | null;
  role?: string | null;
  method?: string;
  path?: string;
}

/** Report an unexpected (5xx) error. User context is limited to {id, role}; the path carries no query string. */
export function captureServerError(exception: unknown, context: ErrorContext = {}): void {
  if (!enabled) return;
  Sentry.withScope(scope => {
    if (context.userId || context.role) {
      scope.setUser({ ...(context.userId && { id: context.userId }), ...(context.role && { role: context.role }) });
    }
    if (context.method) scope.setTag('http.method', context.method);
    if (context.path) scope.setTag('http.path', context.path);
    Sentry.captureException(exception);
  });
}
