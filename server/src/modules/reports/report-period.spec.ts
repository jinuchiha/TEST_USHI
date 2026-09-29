import { BadRequestException } from '@nestjs/common';
import {
  buildReportPeriod, DEFAULT_REPORTS_TIMEZONE, localDateAt, parseLocalDate, resolveTimezone, startOfLocalDay,
} from './report-period';

describe('resolveTimezone', () => {
  it('defaults to Asia/Dubai when unset or blank', () => {
    expect(resolveTimezone(undefined)).toBe(DEFAULT_REPORTS_TIMEZONE);
    expect(resolveTimezone('  ')).toBe('Asia/Dubai');
  });
  it('keeps a valid IANA zone', () => expect(resolveTimezone('Europe/London')).toBe('Europe/London'));
  it('falls back on an unknown zone instead of crashing', () => expect(resolveTimezone('Mars/Olympus')).toBe('Asia/Dubai'));
});

describe('parseLocalDate', () => {
  it('parses a real date', () => expect(parseLocalDate('2026-09-29')).toEqual({ y: 2026, m: 9, d: 29 }));
  it.each(['2026-02-30', '2026-13-01', '29-09-2026', '2026-9-1', ''])('rejects %j', v => expect(parseLocalDate(v)).toBeNull());
});

describe('Dubai boundaries (UTC+4, no DST)', () => {
  const tz = 'Asia/Dubai';

  it('local midnight is 20:00 UTC the previous day', () => {
    expect(startOfLocalDay({ y: 2026, m: 9, d: 1 }, tz).toISOString()).toBe('2026-08-31T20:00:00.000Z');
  });

  it('defaults to the current Dubai month and Dubai today', () => {
    // 21:30 UTC on 30 Sep is already 1 Oct 01:30 in Dubai.
    const p = buildReportPeriod({ timezone: tz, now: new Date('2026-09-30T21:30:00Z') });
    expect(p.fromDate).toBe('2026-10-01');
    expect(p.toDate).toBe('2026-10-31');
    expect(p.start.toISOString()).toBe('2026-09-30T20:00:00.000Z');
    expect(p.end.toISOString()).toBe('2026-10-31T20:00:00.000Z');
    expect(p.todayDate).toBe('2026-10-01');
    expect(p.todayStart.toISOString()).toBe('2026-09-30T20:00:00.000Z');
    expect(p.todayEnd.toISOString()).toBe('2026-10-01T20:00:00.000Z');
  });

  it('uses an explicit inclusive range and derives `to` from `from`s month', () => {
    const p = buildReportPeriod({ timezone: tz, from: '2026-02-01', now: new Date('2026-09-29T08:00:00Z') });
    expect(p.toDate).toBe('2026-02-28');
    expect(p.end.toISOString()).toBe('2026-02-28T20:00:00.000Z');
    expect(p.todayDate).toBe('2026-09-29');
  });
});

describe('DST zone boundaries (America/New_York)', () => {
  const tz = 'America/New_York';

  it('month containing the spring-forward switch: start at -05:00, end at -04:00', () => {
    const p = buildReportPeriod({ timezone: tz, from: '2026-03-01', now: new Date('2026-03-15T12:00:00Z') });
    expect(p.start.toISOString()).toBe('2026-03-01T05:00:00.000Z');
    expect(p.end.toISOString()).toBe('2026-04-01T04:00:00.000Z');
  });

  it('the switch day itself is 23 hours long', () => {
    // DST starts 2026-03-08 02:00 local.
    const p = buildReportPeriod({ timezone: tz, now: new Date('2026-03-08T15:00:00Z') });
    expect(p.todayDate).toBe('2026-03-08');
    expect(p.todayEnd.getTime() - p.todayStart.getTime()).toBe(23 * 3_600_000);
  });

  it('fall-back day is 25 hours long', () => {
    const p = buildReportPeriod({ timezone: tz, now: new Date('2026-11-01T15:00:00Z') });
    expect(p.todayEnd.getTime() - p.todayStart.getTime()).toBe(25 * 3_600_000);
  });

  it('reads today in the zone, not in UTC', () => {
    expect(localDateAt(new Date('2026-07-01T02:00:00Z'), tz)).toEqual({ y: 2026, m: 6, d: 30 });
  });
});

describe('buildReportPeriod validation', () => {
  const tz = 'Asia/Dubai';
  it.each([
    [{ from: 'yesterday' }],
    [{ from: '2026-01-01', to: '2026-02-31' }],
    [{ from: '2026-03-01', to: '2026-02-01' }],
    [{ from: '2025-01-01', to: '2026-06-01' }],
  ])('rejects %j', q => {
    expect(() => buildReportPeriod({ timezone: tz, ...q })).toThrow(BadRequestException);
  });
});
