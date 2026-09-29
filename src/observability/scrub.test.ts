import { describe, expect, it } from 'vitest';
import { deepScrub, pickUser, REDACTED, scrubBreadcrumb, scrubEvent, scrubRequest, scrubString, stripQuery } from './scrub';

describe('scrubString', () => {
  it.each([
    ['CNIC with dashes', 'cnic 35202-1234567-1 found', 'cnic [REDACTED_CNIC] found'],
    ['CNIC without dashes', 'id 3520212345671', 'id [REDACTED_CNIC]'],
    ['Emirates ID with dashes', 'eid 784-1990-1234567-1', 'eid [REDACTED_EID]'],
    ['Emirates ID without dashes', 'eid 784199012345671', 'eid [REDACTED_EID]'],
    ['UAE +971 mobile', 'call +971 50 123 4567 now', 'call [REDACTED_PHONE] now'],
    ['UAE 00971 mobile', 'call 00971501234567', 'call [REDACTED_PHONE]'],
    ['UAE local 05x mobile', 'call 050-123-4567', 'call [REDACTED_PHONE]'],
    ['PK +92 mobile', 'call +92 300 1234567', 'call [REDACTED_PHONE]'],
    ['PK local 03xx mobile', 'call 0300-1234567', 'call [REDACTED_PHONE]'],
    ['email', 'from ali.khan+x@example.co.uk', 'from [REDACTED_EMAIL]'],
    ['long number', 'acct 1234567890123456', 'acct [REDACTED_NUMBER]'],
  ])('redacts %s', (_label, input, expected) => {
    expect(scrubString(input)).toBe(expected);
  });

  it('redacts JWTs', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    expect(scrubString(`Bearer ${jwt}`)).toBe('Bearer [REDACTED_JWT]');
  });

  it('leaves ordinary text and short numbers alone', () => {
    const text = 'Error: relation "cases" does not exist at line 42 (status 500)';
    expect(scrubString(text)).toBe(text);
  });
});

describe('stripQuery', () => {
  it('drops query string and fragment', () => {
    expect(stripQuery('https://api.x.com/api/debtors?phone=0501234567#top')).toBe('https://api.x.com/api/debtors');
  });

  it('scrubs PII embedded in the path', () => {
    expect(stripQuery('/api/debtors/by-cnic/35202-1234567-1')).toBe('/api/debtors/by-cnic/[REDACTED_CNIC]');
  });
});

describe('deepScrub', () => {
  it('redacts values under sensitive keys and scrubs nested strings without mutating input', () => {
    const input = {
      password: 'hunter2',
      nested: { phoneNumber: '0501234567', note: 'debtor mail a@b.com', count: 3 },
      list: ['35202-1234567-1'],
      vars: { secretLocal: 'x' },
    };
    const snapshot = JSON.parse(JSON.stringify(input));
    const out = deepScrub(input) as Record<string, unknown>;
    expect(out).toEqual({
      password: REDACTED,
      nested: { phoneNumber: REDACTED, note: 'debtor mail [REDACTED_EMAIL]', count: 3 },
      list: ['[REDACTED_CNIC]'],
    });
    expect(input).toEqual(snapshot);
  });

  it('truncates very deep structures', () => {
    let deep: Record<string, unknown> = { leaf: 'x' };
    for (let i = 0; i < 20; i++) deep = { child: deep };
    expect(JSON.stringify(deepScrub(deep))).toContain('[TRUNCATED]');
  });
});

describe('pickUser', () => {
  it('keeps only id and role', () => {
    expect(pickUser({ id: 'u1', role: 'officer', email: 'a@b.com', name: 'Ali', ip_address: '1.2.3.4' })).toEqual({ id: 'u1', role: 'officer' });
  });

  it('returns undefined when nothing safe remains', () => {
    expect(pickUser({ email: 'a@b.com' })).toBeUndefined();
    expect(pickUser(undefined)).toBeUndefined();
  });
});

describe('scrubRequest', () => {
  it('keeps method, query-less url and user-agent only', () => {
    expect(
      scrubRequest({
        method: 'POST',
        url: 'https://api/x?token=abc',
        data: { cnic: '35202-1234567-1' },
        cookies: { refresh: 'x' },
        query_string: 'token=abc',
        headers: { 'User-Agent': 'Mozilla/5.0', authorization: 'Bearer x', cookie: 'a=b' },
        env: { REMOTE_ADDR: '1.2.3.4' },
      }),
    ).toEqual({ method: 'POST', url: 'https://api/x', headers: { 'user-agent': 'Mozilla/5.0' } });
  });
});

describe('scrubBreadcrumb', () => {
  it('drops console breadcrumbs', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'debtor 0501234567' })).toBeNull();
  });

  it('strips query strings from http breadcrumbs', () => {
    expect(scrubBreadcrumb({ category: 'http', data: { url: 'https://api/x?q=0501234567', method: 'GET', status_code: 500 } })).toEqual({
      category: 'http',
      data: { url: 'https://api/x', method: 'GET', status_code: 500 },
    });
  });
});

describe('scrubEvent', () => {
  it('scrubs message, exception values, extra, request, user and breadcrumbs', () => {
    const event = {
      message: 'failed for 35202-1234567-1',
      exception: { values: [{ type: 'Error', value: 'duplicate key 784-1990-1234567-1', stacktrace: { frames: [{ filename: 'a.js', vars: { cnic: 'x' } }] } }] },
      extra: { debtorName: 'Ali Khan', info: 'call +971501234567' },
      request: { method: 'GET', url: '/api/x?phone=1', headers: { cookie: 'a', 'user-agent': 'UA' }, data: '{"cnic":"1"}' },
      user: { id: 'u1', role: 'manager', email: 'boss@x.com', username: 'boss' },
      breadcrumbs: [{ category: 'console', message: 'x' }, { category: 'navigation', data: { from: '/a?x=1', to: '/b#c' } }],
    };
    const out = scrubEvent(event);
    expect(out.message).toBe('failed for [REDACTED_CNIC]');
    expect((out.exception as { values: { value: string; stacktrace: { frames: object[] } }[] }).values[0].value).toBe('duplicate key [REDACTED_EID]');
    expect((out.exception as { values: { stacktrace: { frames: object[] } }[] }).values[0].stacktrace.frames[0]).toEqual({ filename: 'a.js' });
    expect(out.extra).toEqual({ debtorName: REDACTED, info: 'call [REDACTED_PHONE]' });
    expect(out.request).toEqual({ method: 'GET', url: '/api/x', headers: { 'user-agent': 'UA' } });
    expect(out.user).toEqual({ id: 'u1', role: 'manager' });
    expect(out.breadcrumbs).toEqual([{ category: 'navigation', data: { from: '/a', to: '/b' } }]);
    expect(JSON.stringify(out)).not.toMatch(/boss|Ali Khan|35202|784-1990|501234567|cookie/);
  });

  it('omits request and user when absent', () => {
    const out = scrubEvent({ message: 'ok' });
    expect(out).toEqual({ message: 'ok' });
  });
});
