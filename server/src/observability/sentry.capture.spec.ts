import * as Sentry from '@sentry/node';
import { captureServerError, initSentry, isSentryEnabled } from './sentry';

/** End-to-end through the real SDK with an in-memory transport: nothing leaves the process. */
describe('Sentry capture pipeline (fake transport)', () => {
  const sent: unknown[] = [];

  beforeAll(() => {
    initSentry(
      { SENTRY_DSN: 'https://public@o0.ingest.sentry.io/1', NODE_ENV: 'test' },
      {
        defaultIntegrations: false,
        transport: () => ({
          send: async envelope => {
            sent.push(envelope);
            return {};
          },
          flush: async () => true,
        }),
      },
    );
  });

  afterAll(() => Sentry.close());

  it('reports a 5xx error with PII scrubbed and only {id, role} as user', async () => {
    expect(isSentryEnabled()).toBe(true);
    Sentry.addBreadcrumb({ category: 'console', message: 'debtor 0501234567' });
    Sentry.addBreadcrumb({ category: 'http', data: { url: 'https://api.x/api/debtors?phone=0501234567' } });
    captureServerError(new Error('insert failed for CNIC 35202-1234567-1, mail ali@example.com'), {
      userId: 'u-1',
      role: 'officer',
      method: 'POST',
      path: '/api/debtors/784-1990-1234567-1',
    });
    await Sentry.flush(2000);

    const payload = JSON.stringify(sent);
    expect(sent.length).toBeGreaterThan(0);
    expect(payload).toContain('[REDACTED_CNIC]');
    expect(payload).toContain('[REDACTED_EMAIL]');
    expect(payload).toContain('[REDACTED_EID]');
    expect(payload).not.toMatch(/35202-1234567-1|ali@example\.com|0501234567|784-1990/);
    expect(payload).toContain('"user":{"id":"u-1","role":"officer"}');
    expect(payload).not.toContain('debtor [REDACTED_PHONE]'); // console breadcrumb dropped entirely
  });
});
