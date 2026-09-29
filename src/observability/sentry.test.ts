import { describe, expect, it } from 'vitest';
import { buildSentryOptions, parseSampleRate, setSentryUser } from './sentry';

const DSN = 'https://key@o0.ingest.sentry.io/1';

describe('buildSentryOptions', () => {
  it('returns null (Sentry off, no network) without VITE_SENTRY_DSN', () => {
    expect(buildSentryOptions({})).toBeNull();
    expect(buildSentryOptions({ VITE_SENTRY_DSN: ' ' })).toBeNull();
  });

  it('never enables session replay and disables tracing by default', () => {
    const opts = buildSentryOptions({ VITE_SENTRY_DSN: DSN, MODE: 'production' })!;
    expect(opts.environment).toBe('production');
    expect(opts.tracesSampleRate).toBeUndefined();
    const names = (opts.integrations as { name: string }[]).map(i => i.name);
    expect(names).toEqual([]);
    expect(opts.dataCollection).toMatchObject({ userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false });
  });

  it('adds browser tracing only when a sample rate is set', () => {
    const opts = buildSentryOptions({ VITE_SENTRY_DSN: DSN, VITE_SENTRY_TRACES_SAMPLE_RATE: '0.1' })!;
    expect(opts.tracesSampleRate).toBe(0.1);
    expect((opts.integrations as { name: string }[]).map(i => i.name)).toEqual(['BrowserTracing']);
  });

  it('scrubs events and drops console breadcrumbs', () => {
    const opts = buildSentryOptions({ VITE_SENTRY_DSN: DSN })!;
    const event = opts.beforeSend!(
      { type: undefined, message: 'debtor 0501234567', request: { url: 'https://app/cases?cnic=35202-1234567-1', headers: { Referer: 'x', 'User-Agent': 'UA' } }, user: { id: '7', email: 'a@b.com' } },
      {},
    );
    expect(event).toEqual({ type: undefined, message: 'debtor [REDACTED_PHONE]', request: { url: 'https://app/cases', headers: { 'user-agent': 'UA' } }, user: { id: '7' } });
    expect(opts.beforeBreadcrumb!({ category: 'console', message: 'x' })).toBeNull();
  });
});

describe('parseSampleRate', () => {
  it.each([[undefined, 0], ['', 0], ['x', 0], ['1.5', 0], ['0.5', 0.5]])('%p -> %p', (raw, expected) => {
    expect(parseSampleRate(raw)).toBe(expected);
  });
});

describe('setSentryUser', () => {
  it('is a no-op when Sentry is off', () => {
    expect(() => setSentryUser({ id: '1', role: 'officer' })).not.toThrow();
  });
});
