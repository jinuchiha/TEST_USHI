import { Role } from '../../common/enums';
import { normalisePhone } from './phone';

export const MAX_BODY_CHARS = 1600;

/** Contact policy. Defaults mirror the AI compliance rules ('Calls only 8AM-9PM', 'Max 2 SMS per day'). */
export interface ContactPolicy {
  /** First allowed local hour, inclusive (0-23). */
  hoursStart: number;
  /** First disallowed local hour, exclusive (1-24): 21 means the last message may go at 20:59. */
  hoursEnd: number;
  timeZone: string;
  maxPerDebtorPerDay: number;
  defaultCountry: string;
}

export const DEFAULT_POLICY: ContactPolicy = {
  hoursStart: 8,
  hoursEnd: 21,
  timeZone: 'Asia/Dubai',
  maxPerDebtorPerDay: 2,
  defaultCountry: 'AE',
};

export type BlockCode =
  | 'not_assigned'
  | 'role_not_allowed'
  | 'dnc'
  | 'recipient_not_debtor'
  | 'invalid_number'
  | 'quiet_hours'
  | 'daily_cap'
  | 'empty_body'
  | 'body_too_long'
  | 'unfilled_placeholders';

export interface GuardInput {
  actor: { id: string; role: string };
  assignedOfficerId: string;
  debtor: { phones: string[] | null; isDnc: boolean };
  to: string;
  body: string;
  now: Date;
  /** createdAt of this debtor's recent outbound, non-blocked messages (any channel); only today's count. */
  recentOutboundAt: Date[];
  policy: ContactPolicy;
}

export type GuardResult =
  | { ok: true; to: string; body: string }
  | { ok: false; code: BlockCode; reason: string; to: string | null; body: string };

const ANY_CASE_ROLES = new Set<string>([Role.MANAGER, Role.ADMIN, Role.CEO]);

/** Officers only message debtors on their own cases; managers/admin/CEO any case; other roles never. */
export function canMessageCase(actor: { id: string; role: string }, assignedOfficerId: string): BlockCode | null {
  if (ANY_CASE_ROLES.has(actor.role)) return null;
  if (actor.role === Role.OFFICER) return actor.id === assignedOfficerId ? null : 'not_assigned';
  return 'role_not_allowed';
}

/** Local wall-clock hour (0-23) of `date` in `timeZone`. */
export function localHour(date: Date, timeZone: string): number {
  const part = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(date)
    .find(p => p.type === 'hour');
  return Number(part?.value ?? NaN) % 24;
}

/** Calendar day ("2026-09-29") of `date` in `timeZone`. */
export function localDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function countSameLocalDay(dates: Date[], now: Date, timeZone: string): number {
  const today = localDay(now, timeZone);
  return dates.filter(d => localDay(new Date(d), timeZone) === today).length;
}

/** "Dubai" from "Asia/Dubai" — for human-readable block reasons. */
const zoneLabel = (tz: string) => (tz.split('/').pop() ?? tz).replace(/_/g, ' ');
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

export function quietHoursReason(policy: ContactPolicy): string {
  return `Outside contact hours (${hh(policy.hoursStart)}–${hh(policy.hoursEnd)} ${zoneLabel(policy.timeZone)})`;
}

/**
 * Every compliance rule a message must pass before it may leave the building. Pure: all state
 * (clock, today's sends, debtor record) comes in as data so each rule is unit-testable.
 */
export function checkMessage(input: GuardInput): GuardResult {
  const { policy } = input;
  const body = (input.body ?? '').trim();
  const to = normalisePhone(input.to, policy.defaultCountry);
  const block = (code: BlockCode, reason: string): GuardResult => ({ ok: false, code, reason, to, body });

  const access = canMessageCase(input.actor, input.assignedOfficerId);
  if (access === 'not_assigned') return block(access, 'This case is not assigned to you');
  if (access === 'role_not_allowed') return block(access, 'Your role is not allowed to message debtors');

  if (input.debtor.isDnc) return block('dnc', 'Debtor is on the Do-Not-Contact list');

  if (!String(input.to ?? '').trim()) return block('invalid_number', 'No phone number on file for this debtor');
  if (!to) return block('invalid_number', 'Recipient is not a valid phone number');
  const debtorNumbers = (input.debtor.phones ?? []).map(p => normalisePhone(p, policy.defaultCountry));
  if (!debtorNumbers.includes(to)) {
    return block('recipient_not_debtor', "Recipient is not one of the debtor's phone numbers");
  }

  if (!body) return block('empty_body', 'Message is empty');
  if (body.length > MAX_BODY_CHARS) return block('body_too_long', `Message is longer than ${MAX_BODY_CHARS} characters`);
  const unfilled = body.match(/{{\s*[\w.]+\s*}}/g);
  if (unfilled) return block('unfilled_placeholders', `Template has unfilled placeholders: ${[...new Set(unfilled)].join(', ')}`);

  const hour = localHour(input.now, policy.timeZone);
  if (!(hour >= policy.hoursStart && hour < policy.hoursEnd)) return block('quiet_hours', quietHoursReason(policy));

  const sentToday = countSameLocalDay(input.recentOutboundAt, input.now, policy.timeZone);
  if (sentToday >= policy.maxPerDebtorPerDay) {
    return block('daily_cap', `Daily limit reached: ${sentToday} of ${policy.maxPerDebtorPerDay} messages already sent to this debtor today`);
  }

  return { ok: true, to, body };
}
