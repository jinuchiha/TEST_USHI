import * as fs from 'fs';
import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import { Case } from '../cases/entities/case.entity';
import { Action } from '../actions/entities/action.entity';
import { Role } from '../../common/enums';
import { assembleSummary, PortfolioSummaryService, resolveScope, SUMMARY_CACHE_TTL_MS } from './portfolio-summary.service';
import { buildReportPeriod } from './report-period';

const OFFICER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-09-29T08:00:00Z'); // 12:00 in Dubai

/** Metadata-only DataSource (never connects) so QueryBuilders render real Postgres SQL. */
async function metadataOnlyDataSource(): Promise<DataSource> {
  const modulesDir = path.join(__dirname, '..');
  const entities: (new () => unknown)[] = [];
  for (const mod of fs.readdirSync(modulesDir)) {
    const dir = path.join(modulesDir, mod, 'entities');
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.entity.ts'))) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const exported = require(path.join(dir, file)) as Record<string, unknown>;
      entities.push(...(Object.values(exported).filter(v => typeof v === 'function') as (new () => unknown)[]));
    }
  }
  const ds = new DataSource({ type: 'postgres', entities });
  await (ds as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
  return ds;
}

const config = (tz?: string) => ({ get: (key: string) => (key === 'REPORTS_TIMEZONE' ? tz : undefined) }) as unknown as ConfigService;

let ds: DataSource;
beforeAll(async () => { ds = await metadataOnlyDataSource(); }, 60_000);

const newService = () => new PortfolioSummaryService(ds.getRepository(Case), ds.getRepository(Action), config());
const period = () => buildReportPeriod({ timezone: 'Asia/Dubai', now: NOW });
const render = <T extends ObjectLiteral>(qb: SelectQueryBuilder<T>) => {
  const [sql, params] = qb.getQueryAndParameters();
  return { sql, params: params as unknown[] };
};

/** Stubs every query so compute() runs without a database; returns the per-query spies. */
function stubQueries(service: PortfolioSummaryService, rows: Partial<Record<'cases' | 'collections' | 'ptp' | 'status', object[]>> = {}, counts: object = {}) {
  const fake = (many: object[] = [], one: object = {}) =>
    ({ getRawMany: jest.fn().mockResolvedValue(many), getRawOne: jest.fn().mockResolvedValue(one) }) as unknown as SelectQueryBuilder<Case>;
  return {
    cases: jest.spyOn(service, 'buildCasesQuery').mockImplementation(() => fake(rows.cases)),
    collections: jest.spyOn(service, 'buildCollectionsQuery').mockImplementation(() => fake(rows.collections) as unknown as SelectQueryBuilder<Action>),
    counts: jest.spyOn(service, 'buildPeriodCaseCountsQuery').mockImplementation(() => fake([], counts)),
    ptp: jest.spyOn(service, 'buildPtpQuery').mockImplementation(() => fake(rows.ptp)),
    status: jest.spyOn(service, 'buildStatusQuery').mockImplementation(() => fake(rows.status)),
  };
}

describe('resolveScope (role scoping)', () => {
  it('forces officerId to the caller for OFFICER and ignores the query', () => {
    expect(resolveScope({ id: OFFICER_ID, role: Role.OFFICER }, { officerId: OTHER_ID })).toEqual({ officerId: OFFICER_ID, bank: null });
    expect(resolveScope({ id: OFFICER_ID, role: Role.OFFICER }, {})).toEqual({ officerId: OFFICER_ID, bank: null });
  });

  it.each([Role.MANAGER, Role.ADMIN, Role.CEO, Role.FINANCE])('%s sees everything or the requested filter', role => {
    expect(resolveScope({ id: 'x', role }, {})).toEqual({ officerId: null, bank: null });
    expect(resolveScope({ id: 'x', role }, { officerId: OTHER_ID, bank: ' ENBD ' })).toEqual({ officerId: OTHER_ID, bank: 'ENBD' });
  });

  it('rejects a non-UUID officerId and an oversized bank', () => {
    expect(() => resolveScope({ id: 'x', role: Role.MANAGER }, { officerId: "1' OR 1=1" })).toThrow(BadRequestException);
    expect(() => resolveScope({ id: 'x', role: Role.MANAGER }, { bank: 'b'.repeat(256) })).toThrow(BadRequestException);
  });
});

describe('PortfolioSummaryService SQL', () => {
  const allQueries = (s: PortfolioSummaryService, scope: { officerId: string | null; bank: string | null }) => [
    s.buildCasesQuery(scope, period()),
    s.buildCollectionsQuery(scope, period()),
    s.buildPeriodCaseCountsQuery(scope, period()),
    s.buildPtpQuery(scope, period()),
    s.buildStatusQuery(scope, period()),
  ].map(q => render(q as SelectQueryBuilder<ObjectLiteral>));

  it('renders fully parameterised SQL (no leftover :named params, no unquoted property paths)', () => {
    for (const { sql } of allQueries(newService(), { officerId: OFFICER_ID, bank: "O'Brien Bank" })) {
      expect(sql).not.toMatch(/(^|[^:]):[a-zA-Z]/); // every :param became $n (casts use ::)
      expect(sql).not.toMatch(/(^|[\s(=,])[clap]\.[a-zA-Z]/); // every alias.prop was quoted by TypeORM
      expect(sql).not.toContain("O'Brien");
      expect(sql).toMatch(/GROUP BY|COUNT\(\*\)/);
    }
  });

  it('adds the officer and bank scope as bound parameters', () => {
    const { sql, params } = render(newService().buildCasesQuery({ officerId: OFFICER_ID, bank: 'ENBD' }, period()));
    expect(sql).toMatch(/"c"\."assignedOfficerId" = \$\d+/);
    expect(sql).toMatch(/"l"\."bank" = \$\d+/);
    expect(params).toEqual(expect.arrayContaining([OFFICER_ID, 'ENBD']));
    expect(sql).toContain('GROUP BY "c"."assignedOfficerId", "l"."bank", COALESCE("l"."currency", \'AED\')');
  });

  it('has no scope clause for an unfiltered manager query', () => {
    const { sql } = render(newService().buildCasesQuery({ officerId: null, bank: null }, period()));
    expect(sql).not.toMatch(/"c"\."assignedOfficerId" = /);
    expect(sql).not.toMatch(/"l"\."bank" = /);
    expect(sql.split('FROM "cases"')[1]).not.toContain('WHERE'); // FILTER (WHERE ...) in the select list is fine
  });

  it('collections: payment type, positive amounts, Dubai period/today boundaries, verified split', () => {
    const { sql, params } = render(newService().buildCollectionsQuery({ officerId: null, bank: null }, period()));
    expect(sql).toMatch(/WHERE "a"\."type" = \$\d+ AND "a"\."amountPaid" > 0/);
    expect(sql).toContain('"a"."paymentVerifiedByFinanceAt" IS NOT NULL');
    expect(params).toContain('Payment Received');
    const instants = params.filter((p): p is Date => p instanceof Date).map(d => d.toISOString());
    expect(instants).toEqual(expect.arrayContaining([
      '2026-08-31T20:00:00.000Z', // 1 Sep 00:00 Dubai
      '2026-09-30T20:00:00.000Z', // 1 Oct 00:00 Dubai (exclusive end)
      '2026-09-28T20:00:00.000Z', // today start
      '2026-09-29T20:00:00.000Z', // today end
    ]));
    expect(params).toEqual(expect.arrayContaining(['2026-09-01', '2026-09-30', '2026-09-29']));
  });

  it('closed-in-period uses the latest Status Update inside the period, PTP uses the latest promise', () => {
    const counts = render(newService().buildPeriodCaseCountsQuery({ officerId: null, bank: null }, period()));
    expect(counts.sql).toContain('NOT EXISTS (SELECT 1 FROM "actions" "s2"');
    expect(counts.params).toEqual(expect.arrayContaining(['Closed', 'Status Update', 'PTP']));
    const ptp = render(newService().buildPtpQuery({ officerId: null, bank: null }, period()));
    expect(ptp.sql).toContain('ORDER BY "lp"."createdAt" DESC, "lp"."id" DESC LIMIT 1');
    expect(ptp.params).toContain('2026-09-29');
  });
});

describe('PortfolioSummaryService.getSummary', () => {
  afterEach(() => jest.restoreAllMocks());

  it('OFFICER: every query is built with officerId forced to the caller', async () => {
    const service = newService();
    const spies = stubQueries(service);
    const out = await service.getSummary({ id: OFFICER_ID, role: Role.OFFICER }, { officerId: OTHER_ID }, NOW);
    for (const spy of Object.values(spies)) {
      expect(spy).toHaveBeenCalledWith({ officerId: OFFICER_ID, bank: null }, expect.anything());
    }
    expect(out.scope.officerId).toBe(OFFICER_ID);
    expect(out.period).toMatchObject({ from: '2026-09-01', to: '2026-09-30' });
    expect(out.timezone).toBe('Asia/Dubai');
  });

  it('caches per role+filters for 60s, then recomputes', async () => {
    const service = newService();
    const spies = stubQueries(service);
    let now = NOW.getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const user = { id: 'm', role: Role.MANAGER };

    await service.getSummary(user, {}, NOW);
    await service.getSummary(user, {}, NOW);
    expect(spies.cases).toHaveBeenCalledTimes(1);

    await service.getSummary(user, { bank: 'ENBD' }, NOW); // different key
    await service.getSummary({ id: 'c', role: Role.CEO }, {}, NOW); // different role
    expect(spies.cases).toHaveBeenCalledTimes(3);

    now += SUMMARY_CACHE_TTL_MS + 1;
    await service.getSummary(user, {}, NOW);
    expect(spies.cases).toHaveBeenCalledTimes(4);
  });
});

describe('assembleSummary', () => {
  const base = { scope: { officerId: null, bank: null }, period: period(), now: NOW, periodCounts: { closedInPeriod: '3', ptpWithPaymentInPeriod: '1' } };

  it('sums across groups, keeps per-currency amounts and converts to AED', () => {
    const out = assembleSummary({
      ...base,
      caseRows: [
        { officerId: OFFICER_ID, bank: 'ENBD', currency: 'AED', total: '10', active: '8', closed: '2', withdrawn: '0', ptp: '2', contacted: '4', worked: '3', workable: '6', workableContacted: '3', workableWorked: '2', outstanding: '100000.00', workableOutstanding: '90000', original: '200000' },
        { officerId: OFFICER_ID, bank: 'NBK', currency: 'KWD', total: '2', active: '2', closed: '0', withdrawn: '0', ptp: '0', contacted: '0', worked: '1', workable: '2', workableContacted: '0', workableWorked: '1', outstanding: '1000', workableOutstanding: '1000', original: '2000' },
      ],
      collectionRows: [
        { officerId: OFFICER_ID, bank: 'ENBD', currency: 'AED', periodLogged: '5000', periodVerified: '3000', periodLoggedCount: '2', periodVerifiedCount: '1', todayLogged: '1000', todayVerified: '0', todayLoggedCount: '1', todayVerifiedCount: '0', allTimeLogged: '20000', allTimeVerified: '15000', allTimeLoggedCount: '5', allTimeVerifiedCount: '4' },
        { officerId: OFFICER_ID, bank: 'NBK', currency: 'KWD', periodLogged: '100', periodVerified: '100', periodLoggedCount: '1', periodVerifiedCount: '1', todayLogged: '0', todayVerified: '0', todayLoggedCount: '0', todayVerifiedCount: '0', allTimeLogged: '100', allTimeVerified: '100', allTimeLoggedCount: '1', allTimeVerifiedCount: '1' },
      ],
      ptpRows: [{ currency: 'SAR', dueTodayCount: '1', dueTodayAmount: '1000', overdueCount: '2', overdueAmount: '500', upcomingCount: '3', upcomingAmount: '2000' }],
      statusRows: [{ status: 'PTP', subStatus: 'Promise To Pay', count: '2' }, { status: 'CB', subStatus: 'RNR', count: '5' }, { status: 'CB', subStatus: '', count: '3' }],
    });

    expect(out.cases).toMatchObject({ total: 12, active: 10, ptp: 2, contacted: 4, closedInPeriod: 3, ptpWithPaymentInPeriod: 1 });
    expect(out.outstanding.byCurrency).toEqual({ AED: 100000, KWD: 1000 });
    expect(out.outstanding.aed).toBeCloseTo(100000 + 11950, 2);
    expect(out.collections.period.logged.aed).toBeCloseTo(5000 + 1195, 2);
    expect(out.collections.period.verified.aed).toBeCloseTo(3000 + 1195, 2);
    expect(out.collections.period).toMatchObject({ loggedCount: 3, verifiedCount: 2 });
    expect(out.collections.today.logged).toEqual({ byCurrency: { AED: 1000 }, aed: 1000 });
    expect(out.ptp.pending.count).toBe(4);
    expect(out.ptp.pending.amount.aed).toBeCloseTo(3000 * 0.98, 2);
    expect(out.ptp.overdue.count).toBe(2);
    expect(out.rates.contactRate).toBe(40);
    expect(out.rates.ptpConversion).toBe(50);
    expect(out.rates.collectionRate).toBe(Math.round((6195 / 111950) * 1000) / 10);
    expect(out.statusDistribution).toEqual([{ status: 'CB', count: 8 }, { status: 'PTP', count: 2 }]);
    expect(out.officers).toHaveLength(1);
    expect(out.officers[0]).toMatchObject({ officerId: OFFICER_ID, cases: 12, activeCases: 10 });
    expect(out.banks.map(b => b.bank)).toEqual(['ENBD', 'NBK']);
    expect(out.workable).toMatchObject({ cases: 8, contacted: 3, worked: 3 });
  });

  it('returns zeros for an empty portfolio', () => {
    const out = assembleSummary({ ...base, periodCounts: undefined, caseRows: [], collectionRows: [], ptpRows: [], statusRows: [] });
    expect(out.cases.total).toBe(0);
    expect(out.outstanding).toEqual({ byCurrency: {}, aed: 0 });
    expect(out.rates).toEqual({ contactRate: 0, collectionRate: 0, recoveryRate: 0, ptpConversion: 0 });
  });
});
