import { Role } from '../../common/enums';
import {
  DEFAULT_POLICY, GuardInput, MAX_BODY_CHARS, canMessageCase, checkMessage, countSameLocalDay, localHour,
} from './message-guards';
import { normalisePhone, samePhone } from './phone';

const OFFICER = '11111111-1111-1111-1111-111111111111';
const OTHER_OFFICER = '22222222-2222-2222-2222-222222222222';
// 10:00 in Dubai (UTC+4).
const DUBAI_10AM = new Date('2026-09-29T06:00:00Z');

const input = (over: Partial<GuardInput> = {}): GuardInput => ({
  actor: { id: OFFICER, role: Role.OFFICER },
  assignedOfficerId: OFFICER,
  debtor: { phones: ['050 123 4567', '+92 300 1234567'], isDnc: false },
  to: '+971501234567',
  body: 'Dear Ali, please call us about account 1234.',
  now: DUBAI_10AM,
  recentOutboundAt: [],
  policy: DEFAULT_POLICY,
  ...over,
});

const blockedCode = (over: Partial<GuardInput>) => {
  const result = checkMessage(input(over));
  return result.ok ? null : result.code;
};

describe('normalisePhone', () => {
  it.each([
    ['+971501234567', '+971501234567'],
    ['+971 50 123 4567', '+971501234567'],
    ['00971501234567', '+971501234567'],
    ['0501234567', '+971501234567'],
    ['050-123-4567', '+971501234567'],
    ['501234567', '+971501234567'],
    ['971501234567', '+971501234567'],
    ['whatsapp:+971501234567', '+971501234567'],
    ['03001234567', '+923001234567'],
    ['0300-1234567', '+923001234567'],
    ['3001234567', '+923001234567'],
    ['+92 300 1234567', '+923001234567'],
    ['0092 300 1234567', '+923001234567'],
    ['923001234567', '+923001234567'],
  ])('normalises %j to %j', (raw, expected) => {
    expect(normalisePhone(raw)).toBe(expected);
  });

  it('uses the default country for other local numbers', () => {
    expect(normalisePhone('042345678', 'AE')).toBe('+97142345678'); // Dubai landline
    expect(normalisePhone('0421234567', 'PK')).toBe('+92421234567'); // Lahore landline
  });

  it.each([[''], [null], [undefined], ['abc'], ['123'], ['+1234567890123456']])('rejects %j', raw => {
    expect(normalisePhone(raw as string)).toBeNull();
  });

  it('samePhone compares across formats', () => {
    expect(samePhone('0501234567', '+971 50 123 4567')).toBe(true);
    expect(samePhone('0501234567', '0501234568')).toBe(false);
    expect(samePhone('', '')).toBe(false);
  });
});

describe('canMessageCase', () => {
  it('lets officers message only their own cases', () => {
    expect(canMessageCase({ id: OFFICER, role: Role.OFFICER }, OFFICER)).toBeNull();
    expect(canMessageCase({ id: OFFICER, role: Role.OFFICER }, OTHER_OFFICER)).toBe('not_assigned');
  });

  it.each([Role.MANAGER, Role.ADMIN, Role.CEO])('lets %s message any case', role => {
    expect(canMessageCase({ id: 'x', role }, OTHER_OFFICER)).toBeNull();
  });

  it('refuses other roles', () => {
    expect(canMessageCase({ id: 'x', role: Role.FINANCE }, OTHER_OFFICER)).toBe('role_not_allowed');
  });
});

describe('checkMessage', () => {
  it('passes a compliant message and returns the E.164 recipient and trimmed body', () => {
    const result = checkMessage(input({ to: '050 123 4567', body: '  hello  ' }));
    expect(result).toEqual({ ok: true, to: '+971501234567', body: 'hello' });
  });

  it('accepts the debtor Pakistan number in any format', () => {
    expect(checkMessage(input({ to: '03001234567' })).ok).toBe(true);
  });

  it("blocks an officer messaging someone else's case", () => {
    expect(blockedCode({ assignedOfficerId: OTHER_OFFICER })).toBe('not_assigned');
  });

  it("lets a manager message another officer's case", () => {
    expect(checkMessage(input({ actor: { id: 'm1', role: Role.MANAGER }, assignedOfficerId: OTHER_OFFICER })).ok).toBe(true);
  });

  it('blocks a DNC debtor', () => {
    const result = checkMessage(input({ debtor: { phones: ['0501234567'], isDnc: true } }));
    expect(result).toMatchObject({ ok: false, code: 'dnc', reason: 'Debtor is on the Do-Not-Contact list' });
  });

  it("blocks a number that is not one of the debtor's phones (third-party disclosure)", () => {
    const result = checkMessage(input({ to: '+971509999999' }));
    expect(result).toMatchObject({ ok: false, code: 'recipient_not_debtor', to: '+971509999999' });
  });

  it('blocks an invalid or missing number', () => {
    expect(blockedCode({ to: 'not-a-number' })).toBe('invalid_number');
    const missing = checkMessage(input({ to: '' }));
    expect(missing).toMatchObject({ code: 'invalid_number', reason: 'No phone number on file for this debtor' });
  });

  it('blocks when the debtor has no phones at all', () => {
    expect(blockedCode({ debtor: { phones: null, isDnc: false } })).toBe('recipient_not_debtor');
  });

  it('blocks empty and over-long bodies', () => {
    expect(blockedCode({ body: '   ' })).toBe('empty_body');
    expect(blockedCode({ body: 'x'.repeat(MAX_BODY_CHARS + 1) })).toBe('body_too_long');
    expect(checkMessage(input({ body: 'x'.repeat(MAX_BODY_CHARS) })).ok).toBe(true);
  });

  it('blocks unfilled template placeholders', () => {
    const result = checkMessage(input({ body: 'Pay {{settlementAmount}} by {{ expiryDate }}' }));
    expect(result).toMatchObject({ code: 'unfilled_placeholders' });
    expect(!result.ok && result.reason).toContain('{{settlementAmount}}');
  });

  describe('quiet hours (08:00–21:00 Asia/Dubai)', () => {
    it.each([
      ['2026-09-29T03:59:00Z', false], // 07:59 Dubai
      ['2026-09-29T04:00:00Z', true], // 08:00
      ['2026-09-29T16:59:00Z', true], // 20:59
      ['2026-09-29T17:00:00Z', false], // 21:00
      ['2026-09-29T22:00:00Z', false], // 02:00 next day
    ])('at %s allowed=%s', (iso, allowed) => {
      const result = checkMessage(input({ now: new Date(iso) }));
      expect(result.ok).toBe(allowed);
      if (!allowed) expect(result).toMatchObject({ code: 'quiet_hours', reason: 'Outside contact hours (08:00–21:00 Dubai)' });
    });

    it('evaluates the hour in the configured timezone, not the server clock', () => {
      const now = new Date('2026-09-29T03:30:00Z'); // 07:30 Dubai, 08:30 Karachi
      expect(checkMessage(input({ now })).ok).toBe(false);
      const karachi = { ...DEFAULT_POLICY, timeZone: 'Asia/Karachi' };
      expect(checkMessage(input({ now, policy: karachi })).ok).toBe(true);
    });

    it('localHour returns 0-23', () => {
      expect(localHour(new Date('2026-09-29T20:00:00Z'), 'Asia/Dubai')).toBe(0);
      expect(localHour(new Date('2026-09-29T19:59:00Z'), 'Asia/Dubai')).toBe(23);
    });

    it('honours custom hours', () => {
      const policy = { ...DEFAULT_POLICY, hoursStart: 9, hoursEnd: 18 };
      expect(checkMessage(input({ now: new Date('2026-09-29T04:30:00Z'), policy }))).toMatchObject({
        code: 'quiet_hours', reason: 'Outside contact hours (09:00–18:00 Dubai)',
      });
    });
  });

  describe('daily cap (2 per debtor per local day)', () => {
    it('allows the second message and blocks the third', () => {
      const one = [new Date('2026-09-29T05:00:00Z')];
      expect(checkMessage(input({ recentOutboundAt: one })).ok).toBe(true);
      const two = [...one, new Date('2026-09-29T05:30:00Z')];
      expect(checkMessage(input({ recentOutboundAt: two }))).toMatchObject({ code: 'daily_cap' });
    });

    it('counts by calendar day in the contact timezone', () => {
      const dates = [
        new Date('2026-09-28T19:00:00Z'), // 23:00 Dubai on the 28th: yesterday
        new Date('2026-09-28T21:00:00Z'), // 01:00 Dubai on the 29th: today
      ];
      expect(countSameLocalDay(dates, DUBAI_10AM, 'Asia/Dubai')).toBe(1);
      expect(checkMessage(input({ recentOutboundAt: dates })).ok).toBe(true);
    });

    it('honours a custom cap', () => {
      const policy = { ...DEFAULT_POLICY, maxPerDebtorPerDay: 1 };
      expect(blockedCode({ policy, recentOutboundAt: [new Date('2026-09-29T05:00:00Z')] })).toBe('daily_cap');
    });
  });
});
