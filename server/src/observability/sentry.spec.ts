import { buildSentryOptions, captureServerError, isSentryEnabled, parseSampleRate } from './sentry';

describe('buildSentryOptions', () => {
  it('returns null (Sentry off) without a DSN', () => {
    expect(buildSentryOptions({})).toBeNull();
    expect(buildSentryOptions({ SENTRY_DSN: '   ' })).toBeNull();
  });

  it('builds PII-safe options with a DSN', () => {
    const opts = buildSentryOptions({ SENTRY_DSN: 'https://k@o0.ingest.sentry.io/1', NODE_ENV: 'production', SENTRY_RELEASE: 'crm@1.2.3' });
    expect(opts).not.toBeNull();
    expect(opts!.environment).toBe('production');
    expect(opts!.release).toBe('crm@1.2.3');
    expect(opts!.tracesSampleRate).toBeUndefined();
    expect(opts!.dataCollection).toMatchObject({ userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false });
  });

  it('falls back to the package version for the release', () => {
    expect(buildSentryOptions({ SENTRY_DSN: 'https://k@o0.ingest.sentry.io/1' })!.release).toMatch(/^debt-recovery-crm-server@\d/);
  });

  it('beforeSend scrubs the event', () => {
    const opts = buildSentryOptions({ SENTRY_DSN: 'https://k@o0.ingest.sentry.io/1' })!;
    const out = opts.beforeSend!({ type: undefined, message: 'cnic 35202-1234567-1', user: { id: '1', email: 'a@b.com' } }, {});
    expect(out).toEqual({ type: undefined, message: 'cnic [REDACTED_CNIC]', user: { id: '1' } });
  });
});

describe('parseSampleRate', () => {
  it.each([
    [undefined, 0],
    ['', 0],
    ['abc', 0],
    ['-1', 0],
    ['2', 0],
    ['0.25', 0.25],
    ['1', 1],
  ])('%p -> %p', (raw, expected) => {
    expect(parseSampleRate(raw)).toBe(expected);
  });
});

describe('captureServerError', () => {
  it('is a no-op when Sentry was never initialised', () => {
    expect(isSentryEnabled()).toBe(false);
    expect(() => captureServerError(new Error('x'), { userId: '1', role: 'officer' })).not.toThrow();
  });
});
