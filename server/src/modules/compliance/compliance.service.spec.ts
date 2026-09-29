import { BadRequestException, Logger } from '@nestjs/common';
import { ComplianceService } from './compliance.service';
import { GENESIS_HASH } from './hash-chain';

type Row = Record<string, any>;

beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));

/** Postgres-like storage: seq back as string, uuid lower-cased, text via UTF-8, jsonb re-ordered, NUL rejected. */
function stored(row: Row): Row {
  const text = (s: unknown) => {
    if (typeof s !== 'string') return s;
    if (s.includes('\u0000')) throw new Error('invalid byte sequence for encoding "UTF8": 0x00');
    return Buffer.from(s, 'utf8').toString('utf8');
  };
  const jsonb = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(jsonb);
    if (v && typeof v === 'object') {
      const keys = Object.keys(v).sort((a, b) => b.length - a.length || (a < b ? 1 : -1));
      return Object.fromEntries(keys.map(k => [k, jsonb((v as Row)[k])]));
    }
    return text(v);
  };
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'string' ? text(v) : v;
  out.seq = String(row.seq);
  out.actorId = row.actorId ? String(row.actorId).toLowerCase() : null;
  out.caseId = row.caseId ? String(row.caseId).toLowerCase() : null;
  out.occurredAt = new Date(row.occurredAt);
  out.details = row.details == null ? null : jsonb(JSON.parse(JSON.stringify(row.details)));
  return out;
}

function fakeRepo() {
  const rows: Row[] = [];
  const bySeq = () => [...rows].sort((a, b) => Number(a.seq) - Number(b.seq));
  const repo = {
    rows,
    failNext: 0,
    commitThenFail: false,
    insertDelay: 0,
    find: jest.fn(async () => bySeq().reverse().slice(0, 1)),
    insert: jest.fn(async (row: Row) => {
      if (repo.insertDelay) await new Promise(r => setTimeout(r, Math.random() * repo.insertDelay));
      if (repo.failNext > 0) {
        repo.failNext--;
        throw new Error('db down');
      }
      if (rows.some(r => r.seq === String(row.seq))) throw Object.assign(new Error('duplicate key'), { code: '23505' });
      rows.push(stored(row));
      if (repo.commitThenFail) {
        repo.commitThenFail = false;
        throw new Error('connection reset after commit');
      }
    }),
    createQueryBuilder: jest.fn(() => {
      let lastSeq = 0;
      let take = Infinity;
      const qb = {
        where: (_: string, p: { lastSeq: number }) => ((lastSeq = p.lastSeq), qb),
        orderBy: () => qb,
        take: (n: number) => ((take = n), qb),
        getMany: async () => bySeq().filter(r => Number(r.seq) > lastSeq).slice(0, take),
      };
      return qb;
    }),
  };
  return repo;
}

async function setup() {
  const repo = fakeRepo();
  const svc = new ComplianceService(repo as never, { query: jest.fn().mockResolvedValue([]) } as never);
  await svc.onModuleInit();
  return { svc, repo };
}

const ev = (i: number, extra: Row = {}) => ({ action: `test.${i}`, outcome: 'success' as const, details: { i }, ...extra });

async function recordN(svc: ComplianceService, n: number) {
  for (let i = 1; i <= n; i++) await svc.record(ev(i));
}

describe('ComplianceService.record', () => {
  it('links events with sequential seq and prevHash', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 3);
    expect(repo.rows.map(r => r.seq)).toEqual(['1', '2', '3']);
    expect(repo.rows[0].prevHash).toBe(GENESIS_HASH);
    expect(repo.rows[1].prevHash).toBe(repo.rows[0].hash);
    expect(repo.rows[2].prevHash).toBe(repo.rows[1].hash);
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 3 });
  });

  it('keeps concurrent record() calls ordered', async () => {
    const { svc, repo } = await setup();
    repo.insertDelay = 3;
    await Promise.all(Array.from({ length: 25 }, (_, i) => svc.record(ev(i + 1))));
    const ordered = [...repo.rows].sort((a, b) => Number(a.seq) - Number(b.seq));
    expect(ordered.map(r => r.action)).toEqual(Array.from({ length: 25 }, (_, i) => `test.${i + 1}`));
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 25 });
  });

  it('never rejects, retries once, and a dropped event does not break later ones', async () => {
    const { svc, repo } = await setup();
    await svc.record(ev(1));
    repo.failNext = 1; // transient: retried
    await expect(svc.record(ev(2))).resolves.toBeUndefined();
    repo.failNext = 2; // persistent: dropped
    await expect(svc.record(ev(3))).resolves.toBeUndefined();
    await svc.record(ev(4));
    expect(repo.rows.map(r => r.action)).toEqual(['test.1', 'test.2', 'test.4']);
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 3 });
  });

  it('re-reads the head after a failure (an insert that committed but reported an error)', async () => {
    const { svc, repo } = await setup();
    await svc.record(ev(1));
    const headReads = repo.find.mock.calls.length;
    repo.commitThenFail = true;
    await svc.record(ev(2));
    await svc.record(ev(3));
    expect(repo.find.mock.calls.length).toBeGreaterThan(headReads);
    await expect(svc.verify()).resolves.toMatchObject({ ok: true });
  });

  it('recovers from a seq collision with another writer', async () => {
    const { svc, repo } = await setup();
    await svc.record(ev(1));
    // another replica appends seq 2 behind our back
    const other = await setup();
    other.repo.rows.push(...repo.rows);
    await other.svc.record(ev(99));
    repo.rows.splice(0, repo.rows.length, ...other.repo.rows);
    await svc.record(ev(3));
    expect(repo.rows.map(r => r.seq)).toEqual(['1', '2', '3']);
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 3 });
  });

  it('hashes values as the database returns them', async () => {
    const { svc } = await setup();
    await svc.record({
      action: 'odd.values',
      outcome: 'success',
      actorId: 'ABCDEF01-2345-4789-8ABC-DEF012345678',
      userAgent: 'agent\u0000' + '😀'.repeat(200),
      details: { when: new Date(), nan: NaN, gone: undefined, nested: { b: 1, a: [1, { d: 2, c: 3 }] }, s: 'x\u0000\uD800y' },
    });
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 1 });
  });

  it('does nothing (but resolves) when the table could not be created', async () => {
    const repo = fakeRepo();
    const svc = new ComplianceService(repo as never, { query: jest.fn().mockRejectedValue(new Error('no db')) } as never);
    await svc.onModuleInit();
    await expect(svc.record(ev(1))).resolves.toBeUndefined();
    expect(repo.insert).not.toHaveBeenCalled();
  });
});

describe('ComplianceService.verify', () => {
  it('passes on an empty chain', async () => {
    const { svc } = await setup();
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 0 });
  });

  it('detects edited content', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 5);
    repo.rows[2].details = { i: 999 };
    await expect(svc.verify()).resolves.toEqual({ ok: false, checked: 2, brokenAtSeq: 3, reason: 'event content changed' });
  });

  it('detects an edited plain column', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 3);
    repo.rows[1].outcome = 'failed';
    await expect(svc.verify()).resolves.toMatchObject({ ok: false, brokenAtSeq: 2 });
  });

  it('detects a deleted middle row', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 5);
    repo.rows.splice(2, 1);
    await expect(svc.verify()).resolves.toEqual({ ok: false, checked: 2, brokenAtSeq: 3, reason: 'missing or reordered event' });
  });

  it('detects reordered rows', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 4);
    [repo.rows[1].seq, repo.rows[2].seq] = [repo.rows[2].seq, repo.rows[1].seq];
    await expect(svc.verify()).resolves.toMatchObject({ ok: false, brokenAtSeq: 2 });
  });

  it('detects a broken link', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 3);
    repo.rows[1].prevHash = 'f'.repeat(64);
    await expect(svc.verify()).resolves.toEqual({ ok: false, checked: 1, brokenAtSeq: 2, reason: 'link to previous event broken' });
  });

  it('detects a recomputed-but-relinked forgery downstream', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 3);
    repo.rows[0].hash = 'a'.repeat(64); // attacker rewrites row 1's hash to hide an edit
    await expect(svc.verify()).resolves.toMatchObject({ ok: false, brokenAtSeq: 1 });
  });

  it('pages across batch boundaries', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 10);
    await expect(svc.verify({ batchSize: 3 })).resolves.toEqual({ ok: true, checked: 10 });
    repo.rows[6].action = 'tampered';
    await expect(svc.verify({ batchSize: 3 })).resolves.toMatchObject({ ok: false, checked: 6, brokenAtSeq: 7 });
  });

  it('detects truncation of the newest rows only with an off-system anchor', async () => {
    const { svc, repo } = await setup();
    await recordN(svc, 5);
    const anchor = await svc.head();
    expect(anchor).toMatchObject({ seq: 5, hash: repo.rows[4].hash });
    repo.rows.splice(3, 2);
    await expect(svc.verify()).resolves.toEqual({ ok: true, checked: 3 });
    await expect(svc.verify({ anchor })).resolves.toMatchObject({ ok: false, checked: 3, brokenAtSeq: 4 });
  });

  it('fails when the anchored event no longer has the anchored hash', async () => {
    const { svc } = await setup();
    await recordN(svc, 3);
    await expect(svc.verify({ anchor: { seq: 2, hash: 'b'.repeat(64) } })).resolves.toMatchObject({ ok: false, brokenAtSeq: 2 });
    const head = await svc.head();
    await expect(svc.verify({ anchor: head })).resolves.toEqual({ ok: true, checked: 3 });
  });
});

describe('ComplianceService.head', () => {
  it('returns genesis for an empty trail', async () => {
    const { svc } = await setup();
    await expect(svc.head()).resolves.toEqual({ seq: 0, hash: GENESIS_HASH, occurredAt: null });
  });

  it('waits for queued appends and returns the newest event', async () => {
    const { svc, repo } = await setup();
    void svc.record(ev(1));
    void svc.record(ev(2));
    const head = await svc.head();
    expect(head.seq).toBe(2);
    expect(head.hash).toBe(repo.rows[1].hash);
    expect(head.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('ComplianceService.find', () => {
  function qbSpy() {
    const calls: [string, Row?][] = [];
    const qb: Row = {
      andWhere: (sql: string, p?: Row) => (calls.push([sql, p]), qb),
      orderBy: () => qb,
      skip: () => qb,
      take: () => qb,
      getManyAndCount: async () => [[], 0],
    };
    return { qb, calls };
  }

  it('rejects an invalid date instead of querying with Invalid Date', async () => {
    const { svc, repo } = await setup();
    repo.createQueryBuilder.mockReturnValue(qbSpy().qb as never);
    await expect(svc.find({ from: 'not-a-date' })).rejects.toThrow(BadRequestException);
  });

  it('applies filters and pins maxSeq', async () => {
    const { svc, repo } = await setup();
    const spy = qbSpy();
    repo.createQueryBuilder.mockReturnValue(spy.qb as never);
    const res = await svc.find({ caseId: 'ABCDEF01-2345-4789-8ABC-DEF012345678', outcome: 'denied', maxSeq: 7, limit: 9999 });
    expect(spy.calls).toEqual([
      ['e.caseId = :caseId', { caseId: 'abcdef01-2345-4789-8abc-def012345678' }],
      ['e.outcome = :outcome', { outcome: 'denied' }],
      ['e.seq <= :maxSeq', { maxSeq: 7 }],
    ]);
    expect(res.meta).toEqual({ total: 0, page: 1, limit: 500, totalPages: 0 });
  });
});
