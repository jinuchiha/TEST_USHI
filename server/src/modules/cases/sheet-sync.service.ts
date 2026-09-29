import {
  Injectable, Logger, OnModuleInit, OnModuleDestroy, BadRequestException, NotFoundException, ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { createHash } from 'crypto';
import { SheetSource, SheetSyncSummary } from './entities/sheet-source.entity';
import { CasesImportService, ImportResult, REQUIRED_FIELD_LABELS } from './cases-import.service';
import { toCsvExportUrl } from './google-sheet-url';
import { Notification } from '../notifications/entities/notification.entity';

const FETCH_TIMEOUT_MS = 60_000;
const MAX_CSV_BYTES = 20 * 1024 * 1024;
const AUTO_SYNC_TICK_MS = 5 * 60 * 1000;
export const MIN_INTERVAL_MINUTES = 15;
export const MAX_INTERVAL_MINUTES = 24 * 60;

export interface SheetSourceInput {
  name?: string;
  url?: string;
  assignedOfficerId?: string | null;
  mapping?: Record<string, string> | null;
  autoSync?: boolean;
  intervalMinutes?: number;
}

export interface SyncOutcome {
  source: SheetSource;
  result: ImportResult | null;
}

/**
 * Linked Google Sheets as a live case feed.
 * Every admin sees the same sources; auto-sync pulls each sheet on its interval, skips it when
 * the CSV is byte-identical to the last import, and imports only accounts the CRM does not have.
 */
@Injectable()
export class SheetSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SheetSyncService.name);
  private readonly running = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectRepository(SheetSource) private sourcesRepo: Repository<SheetSource>,
    @InjectRepository(Notification) private notifRepo: Repository<Notification>,
    private importService: CasesImportService,
    private dataSource: DataSource,
  ) {}

  async onModuleInit() {
    try {
      await this.ensureTable();
    } catch (err) {
      this.logger.error('Could not create sheet_sources table; sheet sync disabled', err as Error);
      return;
    }
    // ponytail: in-process timer + in-memory lock; move to a DB lease if the API runs as several replicas.
    this.timer = setInterval(() => void this.runDueSyncs(), AUTO_SYNC_TICK_MS);
    this.timer.unref?.(); // never keeps the process (or a test run) alive on its own
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Migrations here are hand-run scripts, so the table provisions itself (idempotent, CockroachDB-safe). */
  private async ensureTable() {
    await this.dataSource.query(`
      CREATE TABLE IF NOT EXISTS sheet_sources (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" VARCHAR(255) NOT NULL,
        "url" TEXT NOT NULL,
        "assignedOfficerId" VARCHAR(36),
        "mapping" JSONB,
        "autoSync" BOOLEAN NOT NULL DEFAULT false,
        "intervalMinutes" INT NOT NULL DEFAULT 60,
        "lastSyncAt" TIMESTAMPTZ,
        "lastStatus" VARCHAR(16),
        "lastError" TEXT,
        "lastResult" JSONB,
        "contentHash" VARCHAR(64),
        "createdBy" UUID NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
  }

  list() {
    return this.sourcesRepo.find({ order: { createdAt: 'DESC' } });
  }

  async create(input: SheetSourceInput, userId: string) {
    const clean = this.validate(input, true);
    await this.assertTabNotLinked(clean.url!);
    return this.sourcesRepo.save(this.sourcesRepo.create({ ...clean, createdBy: userId }));
  }

  /** Compare the normalized export target: "/edit#gid=0", "?gid=0" and a bare link are the same tab. */
  private async assertTabNotLinked(url: string, exceptId?: string) {
    const target = toCsvExportUrl(url);
    const duplicate = (await this.sourcesRepo.find()).find(s => s.id !== exceptId && toCsvExportUrl(s.url) === target);
    if (duplicate) throw new ConflictException(`This sheet tab is already linked as "${duplicate.name}"`);
  }

  async update(id: string, input: SheetSourceInput) {
    const source = await this.get(id);
    const clean = this.validate(input, false);
    if (clean.url && clean.url !== source.url) await this.assertTabNotLinked(clean.url, id);
    // A different tab or a new mapping means the next sync must re-read even if the CSV is unchanged.
    const resetHash = (clean.url && clean.url !== source.url) || clean.mapping !== undefined || clean.assignedOfficerId !== undefined;
    return this.sourcesRepo.save({ ...source, ...clean, ...(resetHash ? { contentHash: null } : {}) });
  }

  async remove(id: string) {
    const source = await this.get(id);
    await this.sourcesRepo.remove(source);
  }

  /** Read the sheet and show the detected mapping without importing anything. */
  async preview(input: { url?: string; mapping?: Record<string, string> | null }) {
    const csvUrl = this.csvUrlOrThrow(input.url);
    const csv = await this.fetchCsv(csvUrl);
    const { headers, rows } = this.importService.parseCsv(csv);
    return this.importService.buildPreview(headers, rows, input.mapping ?? null);
  }

  async sync(id: string, userId: string, trigger: 'manual' | 'auto' = 'manual'): Promise<SyncOutcome> {
    if (this.running.has(id)) throw new ConflictException('This sheet is already syncing');
    this.running.add(id);
    const source = await this.get(id).catch(err => { this.running.delete(id); throw err; });
    try {
      return await this.doSync(source, userId, trigger);
    } finally {
      this.running.delete(id);
    }
  }

  private async doSync(source: SheetSource, userId: string, trigger: 'manual' | 'auto'): Promise<SyncOutcome> {
    const now = new Date();
    try {
      const csv = await this.fetchCsv(this.csvUrlOrThrow(source.url));
      const hash = createHash('sha256').update(csv).digest('hex');
      const { headers, rows } = this.importService.parseCsv(csv);

      if (hash === source.contentHash) {
        const summary: SheetSyncSummary = { rowCount: rows.length, imported: 0, skipped: 0, balanceChanges: 0, unchanged: true };
        const saved = await this.sourcesRepo.save({ ...source, lastSyncAt: now, lastStatus: 'ok' as const, lastError: null, lastResult: summary });
        return { source: saved, result: null };
      }

      const mapping = this.importService.detectFieldMapping(headers, source.mapping);
      const missing = this.importService.missingRequired(mapping);
      if (missing.length) {
        // Sheet layout changed (column renamed/removed): stop instead of importing half-empty cases.
        throw new BadRequestException(`Sheet columns changed — cannot find: ${missing.map(f => REQUIRED_FIELD_LABELS[f] ?? f).join(', ')}. Fix the mapping in Import Center.`);
      }

      const result = await this.importService.importCases(
        rows, mapping, source.assignedOfficerId || 'unassigned', userId, `Google Sheet "${source.name}"`,
      );
      const summary: SheetSyncSummary = {
        rowCount: rows.length,
        imported: result.imported,
        skipped: result.skipped,
        balanceChanges: result.balanceChangeCount,
      };
      const saved = await this.sourcesRepo.save({
        ...source, lastSyncAt: now, lastStatus: 'ok' as const, lastError: null, lastResult: summary, contentHash: hash,
      });
      if (trigger === 'auto' && result.imported > 0) {
        await this.notify(source, `Sheet "${source.name}" synced: ${result.imported} new cases imported`
          + (result.balanceChangeCount ? `, ${result.balanceChangeCount} balances differ from the CRM` : '') + '.');
      }
      return { source: saved, result };
    } catch (err) {
      const message = (err as Error).message || 'Sync failed';
      // Persisting the error must never hide the real cause from the admin.
      const saved = await this.sourcesRepo
        .save({ ...source, lastSyncAt: now, lastStatus: 'error' as const, lastError: message })
        .catch(saveErr => {
          this.logger.error(`Could not store sync error for "${source.name}"`, saveErr as Error);
          return source;
        });
      // Tell the owner once when a healthy sheet starts failing, not on every tick.
      if (trigger === 'auto' && source.lastStatus !== 'error') {
        await this.notify(source, `Sheet "${source.name}" failed to sync: ${message}`, 'Urgent');
      }
      if (trigger === 'manual') throw err;
      this.logger.warn(`Auto-sync of "${source.name}" failed: ${message}`);
      return { source: saved, result: null };
    }
  }

  async runDueSyncs() {
    const sources = await this.sourcesRepo.find({ where: { autoSync: true } }).catch(err => {
      this.logger.error('Auto-sync lookup failed', err as Error);
      return [] as SheetSource[];
    });
    const now = Date.now();
    for (const source of sources) {
      const due = !source.lastSyncAt || now - new Date(source.lastSyncAt).getTime() >= source.intervalMinutes * 60_000;
      if (!due || this.running.has(source.id)) continue;
      // Sequential on purpose: each import holds the full account index in memory.
      await this.sync(source.id, source.createdBy, 'auto').catch(err => this.logger.error(`Auto-sync ${source.id}`, err as Error));
    }
  }

  private async notify(source: SheetSource, message: string, priority: 'Normal' | 'Urgent' = 'Normal') {
    await this.notifRepo
      .save(this.notifRepo.create({
        senderId: source.createdBy, senderName: 'Sheet Sync', recipientId: source.createdBy, message, priority,
      }))
      .catch(err => this.logger.error('Could not save sync notification', err as Error));
  }

  private async get(id: string) {
    const source = await this.sourcesRepo.findOne({ where: { id } });
    if (!source) throw new NotFoundException('Sheet source not found');
    return source;
  }

  private csvUrlOrThrow(url: string | undefined) {
    const csvUrl = url ? toCsvExportUrl(url) : null;
    if (!csvUrl) throw new BadRequestException('Not a Google Sheets link (expected https://docs.google.com/spreadsheets/d/...)');
    return csvUrl;
  }

  private async fetchCsv(csvUrl: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(csvUrl, { redirect: 'follow', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (err) {
      throw new BadRequestException(`Could not reach Google Sheets: ${(err as Error).message}`);
    }
    const type = res.headers.get('content-type') ?? '';
    if (res.status === 401 || res.status === 403 || (res.ok && !type.includes('text/csv'))) {
      throw new BadRequestException('Sheet is not public. In Google Sheets: Share → General access → "Anyone with the link" (Viewer).');
    }
    if (!res.ok) throw new BadRequestException(`Google Sheets answered ${res.status}. Check the link and that the tab still exists.`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_CSV_BYTES) {
      throw new BadRequestException('Sheet is larger than 20 MB; split it into tabs.');
    }
    // Content-Length can be absent (chunked), so count bytes while streaming and stop at the cap.
    const reader = res.body?.getReader();
    if (!reader) return '';
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CSV_BYTES) {
        await reader.cancel();
        throw new BadRequestException('Sheet is larger than 20 MB; split it into tabs.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf-8');
  }

  private validate(input: SheetSourceInput, isCreate: boolean): Partial<SheetSource> {
    const out: Partial<SheetSource> = {};
    if (input.url !== undefined || isCreate) {
      const url = String(input.url ?? '').trim();
      this.csvUrlOrThrow(url);
      out.url = url;
    }
    if (input.name !== undefined || isCreate) {
      const name = String(input.name ?? '').trim().slice(0, 255);
      if (!name) throw new BadRequestException('Name is required');
      out.name = name;
    }
    if (input.assignedOfficerId !== undefined) {
      const id = input.assignedOfficerId || null;
      if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestException('assignedOfficerId must be a user id');
      out.assignedOfficerId = id;
    }
    if (input.mapping !== undefined) {
      if (input.mapping !== null && (typeof input.mapping !== 'object' || Array.isArray(input.mapping))) {
        throw new BadRequestException('mapping must be an object');
      }
      out.mapping = input.mapping
        ? Object.fromEntries(Object.entries(input.mapping).filter(([, h]) => typeof h === 'string' && h))
        : null;
    }
    if (input.autoSync !== undefined) out.autoSync = Boolean(input.autoSync);
    if (input.intervalMinutes !== undefined) {
      const n = Math.round(Number(input.intervalMinutes));
      if (!Number.isFinite(n) || n < MIN_INTERVAL_MINUTES || n > MAX_INTERVAL_MINUTES) {
        throw new BadRequestException(`intervalMinutes must be ${MIN_INTERVAL_MINUTES}–${MAX_INTERVAL_MINUTES}`);
      }
      out.intervalMinutes = n;
    }
    return out;
  }
}
