import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import { Case } from '../cases/entities/case.entity';
import { Action } from '../actions/entities/action.entity';
import { ActionType, CRMStatus, Role } from '../../common/enums';
import { EXCHANGE_RATES_TO_AED, Money, toMoney } from './exchange-rates';
import { buildReportPeriod, ReportPeriod, resolveTimezone } from './report-period';
import { TtlCache } from './ttl-cache';
import type {
  BankSummaryRow, CollectionTotals, OfficerSummaryRow, PortfolioScope, PortfolioSummary, PtpBucket,
} from './portfolio-summary.types';

export const SUMMARY_CACHE_TTL_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BANK_LENGTH = 255;

const INACTIVE_STATUSES = [CRMStatus.CLOSED, CRMStatus.WITHDRAWN];
/** statusCodes that keep a case off the officer's worklist (mirrors OfficerDashboard allCasesBase). */
const NOT_WORKABLE_CODES = ['NEW', 'RE-ASSIGN'];

// SQL fragments. Property paths (c.crmStatus) are rewritten by TypeORM; raw subquery aliases are quoted by hand.
const ACTIVE = 'c.crmStatus NOT IN (:...inactiveStatuses)';
const WORKABLE = `${ACTIVE} AND COALESCE(c.statusCode, '') NOT IN (:...notWorkableCodes)`;
const CURRENCY = `COALESCE(l.currency, 'AED')`;
const VERIFIED = '"a"."paymentVerifiedByFinanceAt" IS NOT NULL';
/** A payment belongs to a day by attributionDate (local DATE) when set, else by createdAt (instant). */
const IN_PERIOD = (x: string) =>
  `((${x}."attributionDate" IS NOT NULL AND ${x}."attributionDate" >= :periodFromDate AND ${x}."attributionDate" <= :periodToDate)` +
  ` OR (${x}."attributionDate" IS NULL AND ${x}."createdAt" >= :periodStart AND ${x}."createdAt" < :periodEnd))`;
const IN_TODAY = (x: string) =>
  `((${x}."attributionDate" IS NOT NULL AND ${x}."attributionDate" = :todayDate)` +
  ` OR (${x}."attributionDate" IS NULL AND ${x}."createdAt" >= :todayStart AND ${x}."createdAt" < :todayEnd))`;
/** "Closed in period": now Closed and its latest Status Update (the one that closed it) is in the period. */
const CLOSED_IN_PERIOD =
  'c.crmStatus = :closedStatus' +
  ' AND EXISTS (SELECT 1 FROM "actions" "s" WHERE "s"."caseId" = "c"."id" AND "s"."type" = :statusUpdateType' +
  ' AND "s"."createdAt" >= :periodStart AND "s"."createdAt" < :periodEnd)' +
  ' AND NOT EXISTS (SELECT 1 FROM "actions" "s2" WHERE "s2"."caseId" = "c"."id" AND "s2"."type" = :statusUpdateType' +
  ' AND "s2"."createdAt" >= :periodEnd)';
const PTP_PAID_IN_PERIOD =
  'c.crmStatus = :ptpStatus AND EXISTS (SELECT 1 FROM "actions" "pp" WHERE "pp"."caseId" = "c"."id"' +
  ` AND "pp"."type" = :paymentType AND "pp"."amountPaid" > 0 AND ${IN_PERIOD('"pp"')})`;
const LATEST_PROMISE =
  'p.id = (SELECT "lp"."id" FROM "actions" "lp" WHERE "lp"."caseId" = "c"."id" AND "lp"."promisedDate" IS NOT NULL' +
  ' ORDER BY "lp"."createdAt" DESC, "lp"."id" DESC LIMIT 1)';

type Raw = Record<string, string | number | null>;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v) || 0);
const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);

export interface SummaryUser {
  id: string;
  role: string;
}

/** Role scoping: an OFFICER only ever sees their own cases, whatever the query says. */
export function resolveScope(user: SummaryUser, query: { officerId?: string; bank?: string }): PortfolioScope {
  const bank = query.bank?.trim() || null;
  if (bank && bank.length > MAX_BANK_LENGTH) throw new BadRequestException('bank is too long');
  if (user.role === Role.OFFICER) return { officerId: user.id, bank };
  const officerId = query.officerId?.trim() || null;
  if (officerId && !UUID.test(officerId)) throw new BadRequestException('officerId must be a UUID');
  return { officerId, bank };
}

export const summaryCacheKey = (role: string, scope: PortfolioScope, period: ReportPeriod) =>
  [role, scope.officerId ?? '*', scope.bank ?? '*', period.fromDate, period.toDate, period.todayDate].join('|');

/** Accumulates per-currency amounts, then folds them into Money. */
class MoneyBag {
  private readonly amounts = new Map<string, number>();
  add(currency: string, amount: number): void {
    if (amount) this.amounts.set(currency, (this.amounts.get(currency) ?? 0) + amount);
  }
  money(): Money {
    return toMoney(this.amounts.entries());
  }
}

@Injectable()
export class PortfolioSummaryService {
  private readonly cache = new TtlCache<PortfolioSummary>(SUMMARY_CACHE_TTL_MS);
  private readonly timezone: string;

  constructor(
    @InjectRepository(Case) private readonly casesRepo: Repository<Case>,
    @InjectRepository(Action) private readonly actionsRepo: Repository<Action>,
    config: ConfigService,
  ) {
    this.timezone = resolveTimezone(config.get<string>('REPORTS_TIMEZONE'));
  }

  getSummary(
    user: SummaryUser,
    query: { from?: string; to?: string; officerId?: string; bank?: string },
    now: Date = new Date(),
  ): Promise<PortfolioSummary> {
    const scope = resolveScope(user, query);
    const period = buildReportPeriod({ from: query.from, to: query.to, timezone: this.timezone, now });
    return this.cache.getOrLoad(summaryCacheKey(user.role, scope, period), () => this.compute(scope, period, now));
  }

  private params(period: ReportPeriod): ObjectLiteral {
    return {
      inactiveStatuses: INACTIVE_STATUSES,
      notWorkableCodes: NOT_WORKABLE_CODES,
      closedStatus: CRMStatus.CLOSED,
      withdrawnStatus: CRMStatus.WITHDRAWN,
      ptpStatus: CRMStatus.PTP,
      contact: 'Contact',
      work: 'Work',
      paymentType: ActionType.PAYMENT_RECEIVED,
      statusUpdateType: ActionType.STATUS_UPDATE,
      periodFromDate: period.fromDate,
      periodToDate: period.toDate,
      periodStart: period.start,
      periodEnd: period.end,
      todayDate: period.todayDate,
      todayStart: period.todayStart,
      todayEnd: period.todayEnd,
    };
  }

  private scoped<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, scope: PortfolioScope): SelectQueryBuilder<T> {
    if (scope.officerId) qb.andWhere('c.assignedOfficerId = :scopeOfficerId', { scopeOfficerId: scope.officerId });
    if (scope.bank) qb.andWhere('l.bank = :scopeBank', { scopeBank: scope.bank });
    return qb;
  }

  /**
   * Portfolio counts/sums grouped by (officer, bank, currency). Row count is bounded by the number of
   * distinct combinations (officers × banks × currencies), never by the number of cases.
   */
  buildCasesQuery(scope: PortfolioScope, period: ReportPeriod): SelectQueryBuilder<Case> {
    const qb = this.casesRepo.createQueryBuilder('c')
      .leftJoin('c.loan', 'l')
      .select('c.assignedOfficerId', 'officerId')
      .addSelect('l.bank', 'bank')
      .addSelect(CURRENCY, 'currency')
      .addSelect('COUNT(*)', 'total')
      .addSelect(`COUNT(*) FILTER (WHERE ${ACTIVE})`, 'active')
      .addSelect('COUNT(*) FILTER (WHERE c.crmStatus = :closedStatus)', 'closed')
      .addSelect('COUNT(*) FILTER (WHERE c.crmStatus = :withdrawnStatus)', 'withdrawn')
      .addSelect('COUNT(*) FILTER (WHERE c.crmStatus = :ptpStatus)', 'ptp')
      .addSelect(`COUNT(*) FILTER (WHERE ${ACTIVE} AND c.contactStatus = :contact)`, 'contacted')
      .addSelect(`COUNT(*) FILTER (WHERE ${ACTIVE} AND c.workStatus = :work)`, 'worked')
      .addSelect(`COUNT(*) FILTER (WHERE ${WORKABLE})`, 'workable')
      .addSelect(`COUNT(*) FILTER (WHERE ${WORKABLE} AND c.contactStatus = :contact)`, 'workableContacted')
      .addSelect(`COUNT(*) FILTER (WHERE ${WORKABLE} AND c.workStatus = :work)`, 'workableWorked')
      .addSelect(`COALESCE(SUM(l.currentBalance) FILTER (WHERE ${ACTIVE}), 0)`, 'outstanding')
      .addSelect(`COALESCE(SUM(l.currentBalance) FILTER (WHERE ${WORKABLE}), 0)`, 'workableOutstanding')
      .addSelect('COALESCE(SUM(l.originalAmount), 0)', 'original')
      .groupBy('c.assignedOfficerId')
      .addGroupBy('l.bank')
      .addGroupBy(CURRENCY)
      .setParameters(this.params(period));
    return this.scoped(qb, scope);
  }

  /** Payments grouped by (case officer, bank, currency) with period / today / all-time, logged vs verified. */
  buildCollectionsQuery(scope: PortfolioScope, period: ReportPeriod): SelectQueryBuilder<Action> {
    const inPeriod = IN_PERIOD('"a"');
    const inToday = IN_TODAY('"a"');
    const qb = this.actionsRepo.createQueryBuilder('a')
      .innerJoin('a.case', 'c')
      .leftJoin('c.loan', 'l')
      .select('c.assignedOfficerId', 'officerId')
      .addSelect('l.bank', 'bank')
      .addSelect(CURRENCY, 'currency')
      .addSelect(`COALESCE(SUM(a.amountPaid) FILTER (WHERE ${inPeriod}), 0)`, 'periodLogged')
      .addSelect(`COALESCE(SUM(a.amountPaid) FILTER (WHERE ${inPeriod} AND ${VERIFIED}), 0)`, 'periodVerified')
      .addSelect(`COUNT(*) FILTER (WHERE ${inPeriod})`, 'periodLoggedCount')
      .addSelect(`COUNT(*) FILTER (WHERE ${inPeriod} AND ${VERIFIED})`, 'periodVerifiedCount')
      .addSelect(`COALESCE(SUM(a.amountPaid) FILTER (WHERE ${inToday}), 0)`, 'todayLogged')
      .addSelect(`COALESCE(SUM(a.amountPaid) FILTER (WHERE ${inToday} AND ${VERIFIED}), 0)`, 'todayVerified')
      .addSelect(`COUNT(*) FILTER (WHERE ${inToday})`, 'todayLoggedCount')
      .addSelect(`COUNT(*) FILTER (WHERE ${inToday} AND ${VERIFIED})`, 'todayVerifiedCount')
      .addSelect('COALESCE(SUM(a.amountPaid), 0)', 'allTimeLogged')
      .addSelect(`COALESCE(SUM(a.amountPaid) FILTER (WHERE ${VERIFIED}), 0)`, 'allTimeVerified')
      .addSelect('COUNT(*)', 'allTimeLoggedCount')
      .addSelect(`COUNT(*) FILTER (WHERE ${VERIFIED})`, 'allTimeVerifiedCount')
      .where('a.type = :paymentType')
      .andWhere('a.amountPaid > 0')
      .groupBy('c.assignedOfficerId')
      .addGroupBy('l.bank')
      .addGroupBy(CURRENCY)
      .setParameters(this.params(period));
    return this.scoped(qb, scope);
  }

  /** Two period-bound case counts that need correlated EXISTS (kept out of FILTER for portability). */
  buildPeriodCaseCountsQuery(scope: PortfolioScope, period: ReportPeriod): SelectQueryBuilder<Case> {
    const qb = this.casesRepo.createQueryBuilder('c')
      .leftJoin('c.loan', 'l')
      .select('COUNT(*) FILTER (WHERE c.crmStatus = :closedStatus)', 'closedInPeriod')
      .addSelect('COUNT(*) FILTER (WHERE c.crmStatus = :ptpStatus)', 'ptpWithPaymentInPeriod')
      .where(`((${CLOSED_IN_PERIOD}) OR (${PTP_PAID_IN_PERIOD}))`)
      .setParameters(this.params(period));
    return this.scoped(qb, scope);
  }

  /** The latest promise of every PTP case, bucketed against today's local date, per currency. */
  buildPtpQuery(scope: PortfolioScope, period: ReportPeriod): SelectQueryBuilder<Case> {
    const qb = this.casesRepo.createQueryBuilder('c')
      .leftJoin('c.loan', 'l')
      .innerJoin('c.history', 'p')
      .select(CURRENCY, 'currency')
      .addSelect('COUNT(*) FILTER (WHERE p.promisedDate = :todayDate)', 'dueTodayCount')
      .addSelect('COALESCE(SUM(p.promisedAmount) FILTER (WHERE p.promisedDate = :todayDate), 0)', 'dueTodayAmount')
      .addSelect('COUNT(*) FILTER (WHERE p.promisedDate < :todayDate)', 'overdueCount')
      .addSelect('COALESCE(SUM(p.promisedAmount) FILTER (WHERE p.promisedDate < :todayDate), 0)', 'overdueAmount')
      .addSelect('COUNT(*) FILTER (WHERE p.promisedDate > :todayDate)', 'upcomingCount')
      .addSelect('COALESCE(SUM(p.promisedAmount) FILTER (WHERE p.promisedDate > :todayDate), 0)', 'upcomingAmount')
      .where('c.crmStatus = :ptpStatus')
      .andWhere(LATEST_PROMISE)
      .groupBy(CURRENCY)
      .setParameters(this.params(period));
    return this.scoped(qb, scope);
  }

  buildStatusQuery(scope: PortfolioScope, period: ReportPeriod): SelectQueryBuilder<Case> {
    const qb = this.casesRepo.createQueryBuilder('c')
      .leftJoin('c.loan', 'l')
      .select('c.crmStatus', 'status')
      .addSelect('c.subStatus', 'subStatus')
      .addSelect('COUNT(*)', 'count')
      .groupBy('c.crmStatus')
      .addGroupBy('c.subStatus')
      .setParameters(this.params(period));
    return this.scoped(qb, scope);
  }

  private async compute(scope: PortfolioScope, period: ReportPeriod, now: Date): Promise<PortfolioSummary> {
    const [caseRows, collectionRows, periodCounts, ptpRows, statusRows] = await Promise.all([
      this.buildCasesQuery(scope, period).getRawMany<Raw>(),
      this.buildCollectionsQuery(scope, period).getRawMany<Raw>(),
      this.buildPeriodCaseCountsQuery(scope, period).getRawOne<Raw>(),
      this.buildPtpQuery(scope, period).getRawMany<Raw>(),
      this.buildStatusQuery(scope, period).getRawMany<Raw>(),
    ]);
    return assembleSummary({ scope, period, now, caseRows, collectionRows, periodCounts, ptpRows, statusRows });
  }

  /** Test hook. */
  clearCache(): void {
    this.cache.clear();
  }
}

interface AssembleInput {
  scope: PortfolioScope;
  period: ReportPeriod;
  now: Date;
  caseRows: Raw[];
  collectionRows: Raw[];
  periodCounts: Raw | undefined;
  ptpRows: Raw[];
  statusRows: Raw[];
}

const COLLECTION_KEYS = ['period', 'today', 'allTime'] as const;

function sumCollections(rows: Raw[]) {
  const acc = Object.fromEntries(COLLECTION_KEYS.map(k => [k, {
    logged: new MoneyBag(), verified: new MoneyBag(), loggedCount: 0, verifiedCount: 0,
  }])) as Record<(typeof COLLECTION_KEYS)[number], { logged: MoneyBag; verified: MoneyBag; loggedCount: number; verifiedCount: number }>;
  for (const r of rows) {
    const currency = String(r.currency ?? 'AED');
    for (const k of COLLECTION_KEYS) {
      acc[k].logged.add(currency, num(r[`${k}Logged`]));
      acc[k].verified.add(currency, num(r[`${k}Verified`]));
      acc[k].loggedCount += num(r[`${k}LoggedCount`]);
      acc[k].verifiedCount += num(r[`${k}VerifiedCount`]);
    }
  }
  const out = (k: (typeof COLLECTION_KEYS)[number]): CollectionTotals => ({
    logged: acc[k].logged.money(), verified: acc[k].verified.money(),
    loggedCount: acc[k].loggedCount, verifiedCount: acc[k].verifiedCount,
  });
  return { period: out('period'), today: out('today'), allTime: out('allTime') };
}

function sumCases(rows: Raw[]) {
  const counts = { total: 0, active: 0, closed: 0, withdrawn: 0, ptp: 0, contacted: 0, worked: 0, workable: 0, workableContacted: 0, workableWorked: 0 };
  const outstanding = new MoneyBag();
  const workableOutstanding = new MoneyBag();
  const original = new MoneyBag();
  for (const r of rows) {
    for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] += num(r[k]);
    const currency = String(r.currency ?? 'AED');
    outstanding.add(currency, num(r.outstanding));
    workableOutstanding.add(currency, num(r.workableOutstanding));
    original.add(currency, num(r.original));
  }
  return { counts, outstanding: outstanding.money(), workableOutstanding: workableOutstanding.money(), original: original.money() };
}

function sumPtp(rows: Raw[]) {
  const bucket = (prefix: 'dueToday' | 'overdue' | 'upcoming'): PtpBucket => {
    const bag = new MoneyBag();
    let count = 0;
    for (const r of rows) {
      count += num(r[`${prefix}Count`]);
      bag.add(String(r.currency ?? 'AED'), num(r[`${prefix}Amount`]));
    }
    return { count, amount: bag.money() };
  };
  const dueToday = bucket('dueToday');
  const upcoming = bucket('upcoming');
  const pendingBag = new MoneyBag();
  for (const m of [dueToday.amount, upcoming.amount]) {
    for (const [cur, amt] of Object.entries(m.byCurrency)) pendingBag.add(cur, amt);
  }
  return {
    dueToday, overdue: bucket('overdue'), upcoming,
    pending: { count: dueToday.count + upcoming.count, amount: pendingBag.money() },
  };
}

/** Rolls (officer, bank, currency) rows up into one row per `key`. */
function breakdown<K extends 'officerId' | 'bank'>(key: K, caseRows: Raw[], collectionRows: Raw[]) {
  const groups = new Map<string, {
    id: string | null; cases: number; activeCases: number;
    outstanding: MoneyBag; periodLogged: MoneyBag; periodVerified: MoneyBag; todayLogged: MoneyBag;
  }>();
  const group = (r: Raw) => {
    const id = r[key] === null || r[key] === undefined ? null : String(r[key]);
    const k = id ?? '\u0000';
    let g = groups.get(k);
    if (!g) {
      g = { id, cases: 0, activeCases: 0, outstanding: new MoneyBag(), periodLogged: new MoneyBag(), periodVerified: new MoneyBag(), todayLogged: new MoneyBag() };
      groups.set(k, g);
    }
    return g;
  };
  for (const r of caseRows) {
    const g = group(r);
    g.cases += num(r.total);
    g.activeCases += num(r.active);
    g.outstanding.add(String(r.currency ?? 'AED'), num(r.outstanding));
  }
  for (const r of collectionRows) {
    const g = group(r);
    const currency = String(r.currency ?? 'AED');
    g.periodLogged.add(currency, num(r.periodLogged));
    g.periodVerified.add(currency, num(r.periodVerified));
    g.todayLogged.add(currency, num(r.todayLogged));
  }
  return [...groups.values()].map(g => ({
    id: g.id, cases: g.cases, activeCases: g.activeCases, outstanding: g.outstanding.money(),
    periodLogged: g.periodLogged.money(), periodVerified: g.periodVerified.money(), todayLogged: g.todayLogged.money(),
  }));
}

export function assembleSummary(input: AssembleInput): PortfolioSummary {
  const { scope, period, now, caseRows, collectionRows, periodCounts, ptpRows, statusRows } = input;
  const { counts, outstanding, workableOutstanding, original } = sumCases(caseRows);
  const collections = sumCollections(collectionRows);
  const closedInPeriod = num(periodCounts?.closedInPeriod);
  const ptpWithPaymentInPeriod = num(periodCounts?.ptpWithPaymentInPeriod);

  const statusTotals = new Map<string, number>();
  for (const r of statusRows) statusTotals.set(String(r.status), (statusTotals.get(String(r.status)) ?? 0) + num(r.count));

  const officers: OfficerSummaryRow[] = breakdown('officerId', caseRows, collectionRows)
    .filter(r => r.id !== null)
    .map(({ id, ...rest }) => ({ officerId: id as string, ...rest }))
    .sort((a, b) => b.periodLogged.aed - a.periodLogged.aed);
  const banks: BankSummaryRow[] = breakdown('bank', caseRows, collectionRows)
    .map(r => ({
      bank: r.id, cases: r.cases, activeCases: r.activeCases, outstanding: r.outstanding,
      periodLogged: r.periodLogged, periodVerified: r.periodVerified,
    }))
    .sort((a, b) => b.outstanding.aed - a.outstanding.aed);

  return {
    generatedAt: now.toISOString(),
    timezone: period.timezone,
    period: { from: period.fromDate, to: period.toDate, startUtc: period.start.toISOString(), endUtc: period.end.toISOString() },
    today: { date: period.todayDate, startUtc: period.todayStart.toISOString(), endUtc: period.todayEnd.toISOString() },
    scope,
    exchangeRates: EXCHANGE_RATES_TO_AED,
    cases: {
      total: counts.total, active: counts.active, closed: counts.closed, withdrawn: counts.withdrawn,
      ptp: counts.ptp, contacted: counts.contacted, worked: counts.worked, closedInPeriod, ptpWithPaymentInPeriod,
    },
    workable: { cases: counts.workable, contacted: counts.workableContacted, worked: counts.workableWorked, outstanding: workableOutstanding },
    outstanding,
    originalAmount: original,
    collections,
    ptp: sumPtp(ptpRows),
    rates: {
      contactRate: pct(counts.contacted, counts.active),
      collectionRate: pct(collections.period.logged.aed, outstanding.aed),
      recoveryRate: pct(collections.allTime.logged.aed, original.aed),
      ptpConversion: pct(ptpWithPaymentInPeriod, counts.ptp),
    },
    statusDistribution: [...statusTotals.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
    subStatusDistribution: statusRows
      .map(r => ({ status: String(r.status), subStatus: String(r.subStatus ?? ''), count: num(r.count) }))
      .sort((a, b) => b.count - a.count),
    officers,
    banks,
  };
}
