import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ComplianceEvent } from './compliance-event.entity';
import { ChainedFields, GENESIS_HASH, chainHash, toStoredJson, toStoredText } from './hash-chain';

export type ComplianceOutcome = 'success' | 'failed' | 'blocked' | 'denied';

export interface ComplianceEventInput {
  action: string;
  outcome: ComplianceOutcome;
  actorId?: string | null;
  actorRole?: string | null;
  actorName?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  caseId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | null;
}

export interface ComplianceQuery {
  actorId?: string;
  caseId?: string;
  action?: string;
  outcome?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  /** Internal (export): pins the result set so rows appended mid-export cannot shift the offset pages. */
  maxSeq?: number;
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  /** First sequence number whose hash or link does not match, when ok is false. */
  brokenAtSeq?: number;
  reason?: string;
}

/** A head copied off-system earlier (see head()). */
export interface ChainAnchor {
  seq: number;
  hash: string;
}

export interface ChainHead extends ChainAnchor {
  occurredAt: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Cut to the column width, then normalise as the DB will store it (the hash must match the re-read row). */
const clip = (v: string | null | undefined, max: number) => (v ? toStoredText(String(v).slice(0, max)) || null : null);
/** uuid columns come back lower-case, so the lower-case form is what gets hashed. */
const asUuid = (v: string | null | undefined) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null);

function parseDate(v: string | undefined, name: string): Date | undefined {
  if (!v) return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${name} must be an ISO date`);
  return d;
}

/** The exact field set that is hashed — shared by record() and verify(). */
function chainedFields(e: Pick<ComplianceEvent, keyof ChainedFields> | ChainedFieldsInput): ChainedFields {
  return {
    seq: Number(e.seq),
    occurredAt: new Date(e.occurredAt).toISOString(),
    actorId: e.actorId ?? null,
    actorRole: e.actorRole ?? null,
    actorName: e.actorName ?? null,
    action: e.action,
    entityType: e.entityType ?? null,
    entityId: e.entityId ?? null,
    caseId: e.caseId ?? null,
    outcome: e.outcome,
    ip: e.ip ?? null,
    userAgent: e.userAgent ?? null,
    details: e.details ?? null,
  };
}
type ChainedFieldsInput = Omit<ChainedFields, 'seq' | 'occurredAt'> & { seq: number | string; occurredAt: Date | string };

/**
 * Compliance audit trail: append-only, hash-chained events for every change and every read of
 * sensitive debtor data. Recording never throws into the caller — a trail outage must not stop
 * collections work — but failures are logged loudly.
 *
 * Retention: the trail is append-only by design and the application exposes no delete/purge path.
 * Any retention policy (e.g. keep N years for the regulator) must be applied by a DBA as an archived,
 * documented operation — deleting the oldest rows breaks verify() from genesis, so archive the removed
 * range together with its last {seq, hash} and verify the remainder from that anchor.
 */
@Injectable()
export class ComplianceService implements OnModuleInit {
  private readonly logger = new Logger(ComplianceService.name);
  // ponytail: in-process queue serialises the chain within one process. With several API replicas the
  // UNIQUE seq constraint rejects the loser of a race; the append then re-reads the head and retries once,
  // so the chain stays linear, but sustained multi-writer contention can still drop events. Use a single
  // writer or a DB advisory lock if the API is ever scaled out.
  private queue: Promise<void> = Promise.resolve();
  private tip: { seq: number; hash: string } | null = null;
  private ready = false;

  constructor(
    @InjectRepository(ComplianceEvent) private eventsRepo: Repository<ComplianceEvent>,
    private dataSource: DataSource,
  ) {}

  async onModuleInit() {
    try {
      await this.ensureTable();
      this.ready = true;
    } catch (err) {
      this.logger.error('Could not create compliance_events table; compliance trail disabled', err as Error);
    }
  }

  private async ensureTable() {
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS compliance_events (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "seq" BIGINT NOT NULL UNIQUE,
        "occurredAt" TIMESTAMPTZ NOT NULL,
        "actorId" UUID,
        "actorRole" VARCHAR(32),
        "actorName" VARCHAR(255),
        "action" VARCHAR(128) NOT NULL,
        "entityType" VARCHAR(64),
        "entityId" VARCHAR(64),
        "caseId" UUID,
        "outcome" VARCHAR(16) NOT NULL,
        "ip" VARCHAR(64),
        "userAgent" VARCHAR(255),
        "details" JSONB,
        "prevHash" VARCHAR(64) NOT NULL,
        "hash" VARCHAR(64) NOT NULL
      )`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_compliance_case_seq ON compliance_events ("caseId", "seq")`);
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS idx_compliance_actor_seq ON compliance_events ("actorId", "seq")`);
  }

  /** Append one event. Resolves once it is stored (or logged as failed); never rejects. */
  record(input: ComplianceEventInput): Promise<void> {
    // Head reset and retry happen inside the queued step, so the next queued append always sees them.
    const run = this.queue.then(() => this.appendWithRetry(input));
    this.queue = run;
    return run;
  }

  private async appendWithRetry(input: ComplianceEventInput): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.append(input);
        return;
      } catch (err) {
        // Re-read the head next time: the failure may be a seq collision with another writer, or the
        // insert may have committed even though the call failed.
        this.tip = null;
        if (attempt >= 2 || !this.ready) {
          this.logger.error(`Compliance event "${input.action}" was NOT recorded`, err as Error);
          return;
        }
      }
    }
  }

  private async append(input: ComplianceEventInput) {
    if (!this.ready) throw new Error('compliance trail not ready');
    if (!this.tip) {
      const last = await this.eventsRepo.find({ order: { seq: 'DESC' }, take: 1 });
      this.tip = last[0] ? { seq: Number(last[0].seq), hash: last[0].hash } : { seq: 0, hash: GENESIS_HASH };
    }
    const fields = chainedFields({
      seq: this.tip.seq + 1,
      occurredAt: new Date(),
      actorId: asUuid(input.actorId),
      actorRole: clip(input.actorRole, 32),
      actorName: clip(input.actorName, 255),
      action: clip(input.action, 128) ?? 'unknown',
      entityType: clip(input.entityType, 64),
      entityId: clip(input.entityId, 64),
      caseId: asUuid(input.caseId),
      outcome: input.outcome,
      ip: clip(input.ip, 64),
      userAgent: clip(input.userAgent, 255),
      // Hash exactly what jsonb will hand back (Dates as strings, undefined dropped, ...).
      details: toStoredJson(input.details),
    });
    const hash = chainHash(this.tip.hash, fields);
    await this.eventsRepo.insert({
      ...fields,
      // jsonb column: TypeORM's deep-partial type cannot express Record<string, unknown>
      details: fields.details as never,
      seq: String(fields.seq),
      occurredAt: new Date(fields.occurredAt),
      prevHash: this.tip.hash,
      hash,
    });
    this.tip = { seq: fields.seq, hash };
  }

  async find(q: ComplianceQuery) {
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 50));
    const from = parseDate(q.from, 'from');
    const to = parseDate(q.to, 'to');
    const qb = this.eventsRepo.createQueryBuilder('e');
    if (q.actorId && UUID.test(q.actorId)) qb.andWhere('e.actorId = :actorId', { actorId: q.actorId.toLowerCase() });
    if (q.caseId && UUID.test(q.caseId)) qb.andWhere('e.caseId = :caseId', { caseId: q.caseId.toLowerCase() });
    if (q.action) qb.andWhere('e.action ILIKE :action', { action: `%${String(q.action)}%` });
    if (q.outcome) qb.andWhere('e.outcome = :outcome', { outcome: String(q.outcome) });
    if (from) qb.andWhere('e.occurredAt >= :from', { from });
    if (to) qb.andWhere('e.occurredAt <= :to', { to });
    if (q.maxSeq !== undefined) qb.andWhere('e.seq <= :maxSeq', { maxSeq: q.maxSeq });
    qb.orderBy('e.seq', 'DESC').skip((page - 1) * limit).take(limit);
    const [data, total] = await qb.getManyAndCount();
    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  /**
   * Newest event's position and hash. A chain whose newest rows were deleted is still a valid chain, so
   * verify() alone cannot detect truncation. An operator should periodically copy {seq, hash} somewhere
   * outside this system (ticket, email, printout) and later pass it to verify({ anchor }): the anchored
   * event must still exist with the same hash.
   */
  async head(): Promise<ChainHead> {
    await this.queue;
    const [last] = await this.eventsRepo.find({ order: { seq: 'DESC' }, take: 1 });
    if (!last) return { seq: 0, hash: GENESIS_HASH, occurredAt: null };
    return { seq: Number(last.seq), hash: last.hash, occurredAt: new Date(last.occurredAt).toISOString() };
  }

  /**
   * Walk the whole chain in order and recompute every hash. With an anchor (a head copied off-system
   * earlier) the anchored event must also still be present with the same hash, which detects truncation.
   */
  async verify(opts: { batchSize?: number; anchor?: ChainAnchor } = {}): Promise<ChainVerification> {
    const batchSize = opts.batchSize ?? 1000;
    const anchor = opts.anchor;
    // Wait for in-flight appends so the check sees a consistent head.
    await this.queue;
    let prevHash = GENESIS_HASH;
    let expectedSeq = 1;
    let checked = 0;
    let lastSeq = 0;
    for (;;) {
      const rows = await this.eventsRepo
        .createQueryBuilder('e')
        .where('e.seq > :lastSeq', { lastSeq })
        .orderBy('e.seq', 'ASC')
        .take(batchSize)
        .getMany();
      if (!rows.length) {
        if (anchor && checked < anchor.seq) {
          return { ok: false, checked, brokenAtSeq: checked + 1, reason: `chain ends before anchored event ${anchor.seq} (newest events deleted)` };
        }
        return { ok: true, checked };
      }
      for (const row of rows) {
        const seq = Number(row.seq);
        if (seq !== expectedSeq) return { ok: false, checked, brokenAtSeq: expectedSeq, reason: 'missing or reordered event' };
        if (row.prevHash !== prevHash) return { ok: false, checked, brokenAtSeq: seq, reason: 'link to previous event broken' };
        if (chainHash(prevHash, chainedFields(row)) !== row.hash) return { ok: false, checked, brokenAtSeq: seq, reason: 'event content changed' };
        if (anchor && seq === anchor.seq && row.hash !== anchor.hash) {
          return { ok: false, checked, brokenAtSeq: seq, reason: 'event does not match the off-system anchor (chain rewritten)' };
        }
        prevHash = row.hash;
        expectedSeq++;
        checked++;
        lastSeq = seq;
      }
    }
  }
}
