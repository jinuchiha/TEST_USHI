import { BadRequestException } from '@nestjs/common';

/**
 * Reporting-calendar helpers. "This month" and "today" are business-calendar concepts (the office runs
 * on Dubai time), so boundaries are computed here in Node and handed to SQL as plain UTC instants /
 * local DATE strings. That keeps the queries portable (no AT TIME ZONE, which CockroachDB and Postgres
 * resolve slightly differently for DST edge cases).
 */

export const DEFAULT_REPORTS_TIMEZONE = 'Asia/Dubai';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PERIOD_DAYS = 366;
const DAY_MS = 86_400_000;

export interface LocalDate {
  y: number;
  m: number; // 1-12
  d: number;
}

export interface ReportPeriod {
  timezone: string;
  /** Inclusive local dates (YYYY-MM-DD) — compared against DATE columns such as attributionDate. */
  fromDate: string;
  toDate: string;
  /** UTC instants: [start, end) — compared against timestamptz columns such as createdAt. */
  start: Date;
  end: Date;
  todayDate: string;
  todayStart: Date;
  todayEnd: Date;
}

/** Returns a usable IANA zone: the configured one if the runtime knows it, else Asia/Dubai. */
export function resolveTimezone(configured: string | undefined | null): string {
  const tz = (configured ?? '').trim();
  if (!tz) return DEFAULT_REPORTS_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_REPORTS_TIMEZONE;
  }
}

export const formatLocalDate = ({ y, m, d }: LocalDate): string =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Parses YYYY-MM-DD and rejects impossible calendar dates (2026-02-30). */
export function parseLocalDate(value: string): LocalDate | null {
  if (!ISO_DATE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Calendar arithmetic on a local date (no time zone involved). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const lastDayOfMonth = (y: number, m: number): LocalDate => ({ y, m, d: new Date(Date.UTC(y, m, 0)).getUTCDate() });

/** The wall-clock date in `timezone` at `instant`. */
export function localDateAt(instant: Date, timezone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** Offset (ms) of `timezone` from UTC at `instant`; +4h for Dubai. */
function offsetAt(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return wall - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * UTC instant of local midnight at the start of `date` in `timezone`. Two passes handle DST: the
 * offset is re-read at the first guess, which is exact unless the transition sits on midnight itself.
 */
export function startOfLocalDay(date: LocalDate, timezone: string): Date {
  const wallAsUtc = Date.UTC(date.y, date.m - 1, date.d);
  const first = offsetAt(new Date(wallAsUtc), timezone);
  let instant = wallAsUtc - first;
  const second = offsetAt(new Date(instant), timezone);
  if (second !== first) instant = wallAsUtc - second;
  return new Date(instant);
}

/**
 * Builds the reporting period. Defaults: the current month (in `timezone`). `to` defaults to the last day
 * of `from`'s month. Both are inclusive local dates.
 */
export function buildReportPeriod(opts: { from?: string; to?: string; timezone: string; now?: Date }): ReportPeriod {
  const { timezone } = opts;
  const now = opts.now ?? new Date();
  const today = localDateAt(now, timezone);

  const from = opts.from ? parseLocalDate(opts.from) : { y: today.y, m: today.m, d: 1 };
  if (!from) throw new BadRequestException('from must be a valid YYYY-MM-DD date');
  const to = opts.to ? parseLocalDate(opts.to) : lastDayOfMonth(from.y, from.m);
  if (!to) throw new BadRequestException('to must be a valid YYYY-MM-DD date');

  const fromDate = formatLocalDate(from);
  const toDate = formatLocalDate(to);
  if (fromDate > toDate) throw new BadRequestException('from must be on or before to');
  const spanDays = (Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / DAY_MS + 1;
  if (spanDays > MAX_PERIOD_DAYS) throw new BadRequestException(`period cannot exceed ${MAX_PERIOD_DAYS} days`);

  return {
    timezone,
    fromDate,
    toDate,
    start: startOfLocalDay(from, timezone),
    end: startOfLocalDay(addDays(to, 1), timezone),
    todayDate: formatLocalDate(today),
    todayStart: startOfLocalDay(today, timezone),
    todayEnd: startOfLocalDay(addDays(today, 1), timezone),
  };
}
