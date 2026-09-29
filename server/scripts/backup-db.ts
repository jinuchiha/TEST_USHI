/**
 * Encrypted logical backup of every table in the public schema.
 *
 *   npm run backup:db            (from server/, reads server/.env)
 *
 * Output: BACKUP_DIR/<ISO timestamp>/<table>.ndjson.gz.enc + manifest.json
 *   - one JSON object per row per line (NDJSON), gzip-compressed, then AES-256-GCM encrypted
 *   - tables are streamed in keyset-paginated pages of 5000 rows, never loaded whole
 *   - manifest.json: row count, sha256, IV, auth tag and column list per table
 *
 * Env: DB_* (as the app), BACKUP_ENCRYPTION_KEY (required, 32 bytes base64),
 *      BACKUP_DIR (default ./backups), BACKUP_RETENTION_DAYS (default 14).
 * Exits non-zero on any failure; an incomplete run leaves no directory that looks like a backup.
 * See docs/RUNBOOK-backups.md.
 */
import 'dotenv/config';
import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import { Client } from 'pg';
import { keyFingerprint, parseEncryptionKey } from '../src/observability/backup/crypto';
import { foreignKeyEdges, isCockroach, listColumns, listTables, primaryKey, type Queryable } from '../src/observability/backup/catalog';
import { dbTargetFromEnv, describeTarget, toPgConfig } from '../src/observability/backup/db-target';
import { FORMAT_VERSION, MANIFEST_FILE, tableFileName, type ColumnInfo, type Manifest, type TableEntry } from '../src/observability/backup/manifest';
import { backupDirName, parseRetentionDays, selectBackupsToPrune } from '../src/observability/backup/retention';
import { buildPageQuery, orderByDependencies, PAGE_SIZE } from '../src/observability/backup/sql';
import { toNdjson, writeEncryptedNdjson } from '../src/observability/backup/stream';

const log = (msg: string) => process.stdout.write(`[backup] ${msg}\n`);

interface TableJob {
  table: string;
  columns: ColumnInfo[];
  primaryKey: string[];
}

async function describeTable(db: Queryable, table: string): Promise<TableJob> {
  const columns = await listColumns(db, table);
  let pk = await primaryKey(db, table);
  const names = new Set(columns.map(c => c.name));
  if (pk.length === 0 && names.has('id')) pk = ['id'];
  if (pk.length === 0) throw new Error(`table "${table}" has no primary key and no "id" column; cannot paginate it safely`);
  if (pk.some(k => !names.has(k))) log(`warning: "${table}" is keyed on a hidden column (${pk.join(', ')}); restored rows get new keys`);
  return { table, columns, primaryKey: pk };
}

/** Async generator of NDJSON chunks, one chunk per page. Holds at most one page in memory. */
async function* tableRows(db: Queryable, job: TableJob, asOfSystemTime: string | undefined, counter: { rows: number }): AsyncGenerator<string> {
  const columnNames = job.columns.map(c => c.name);
  let cursor: unknown[] | null = null;
  for (;;) {
    const text = buildPageQuery(job.table, columnNames, job.primaryKey, { hasCursor: cursor !== null, asOfSystemTime });
    const { rows } = await db.query(text, cursor ?? []);
    if (rows.length === 0) return;
    counter.rows += rows.length;
    yield toNdjson(rows, columnNames);
    if (rows.length < PAGE_SIZE) return;
    const last = rows[rows.length - 1];
    cursor = job.primaryKey.map(k => last[k]);
  }
}

async function backupTable(db: Queryable, dir: string, key: Buffer, job: TableJob, index: number, asOfSystemTime: string | undefined): Promise<TableEntry> {
  const file = tableFileName(job.table, index);
  const counter = { rows: 0 };
  const written = await writeEncryptedNdjson(tableRows(db, job, asOfSystemTime, counter), join(dir, file), key, job.table);
  return { table: job.table, file, rowCount: counter.rows, ...written, primaryKey: job.primaryKey, columns: job.columns };
}

/** A consistent snapshot: CockroachDB AS OF SYSTEM TIME, or a REPEATABLE READ transaction on PostgreSQL. */
async function openSnapshot(db: Client): Promise<{ asOfSystemTime?: string; label: string }> {
  if (await isCockroach(db)) {
    const { rows } = await db.query<{ ts: string }>('SELECT cluster_logical_timestamp()::STRING AS ts');
    return { asOfSystemTime: rows[0].ts, label: `cockroachdb AS OF SYSTEM TIME ${rows[0].ts}` };
  }
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return { label: 'postgresql repeatable-read transaction' };
}

async function prune(root: string, retentionDays: number, keep: string): Promise<void> {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const names = entries.filter(e => e.isDirectory()).map(e => e.name);
  for (const name of selectBackupsToPrune(names, new Date(), retentionDays, keep)) {
    await fs.rm(join(root, name), { recursive: true, force: true });
    log(`pruned ${name} (older than ${retentionDays} days)`);
  }
}

async function main(): Promise<void> {
  const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
  const retentionDays = parseRetentionDays(process.env.BACKUP_RETENTION_DAYS);
  const root = resolve(process.env.BACKUP_DIR || 'backups');
  const target = dbTargetFromEnv(process.env, 'DB_');

  const startedAt = new Date();
  const name = backupDirName(startedAt);
  const partial = join(root, `${name}.partial`);
  const final = join(root, name);

  const db = new Client(toPgConfig(target));
  await db.connect();
  log(`connected to ${describeTarget(target)}`);
  try {
    await fs.mkdir(partial, { recursive: true, mode: 0o700 });
    const snapshot = await openSnapshot(db);
    log(`snapshot: ${snapshot.label}`);

    const tables = await listTables(db);
    const restoreOrder = orderByDependencies(tables, await foreignKeyEdges(db));
    const entries: TableEntry[] = [];
    for (const table of restoreOrder) {
      const job = await describeTable(db, table);
      const entry = await backupTable(db, partial, key, job, entries.length, snapshot.asOfSystemTime);
      entries.push(entry);
      log(`${table}: ${entry.rowCount} rows`);
    }
    if (!snapshot.asOfSystemTime) await db.query('COMMIT');

    const manifest: Manifest = {
      formatVersion: FORMAT_VERSION,
      createdAt: startedAt.toISOString(),
      database: target.database,
      encryption: { algorithm: 'aes-256-gcm', keyFingerprint: keyFingerprint(key) },
      compression: 'gzip',
      rowFormat: 'ndjson',
      restoreOrder,
      tables: entries,
    };
    await fs.writeFile(join(partial, MANIFEST_FILE), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
    await fs.rename(partial, final);
    log(`done: ${entries.length} tables, ${entries.reduce((n, e) => n + e.rowCount, 0)} rows -> ${final}`);
  } catch (err) {
    await fs.rm(partial, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  } finally {
    await db.end().catch(() => undefined);
  }
  await prune(root, retentionDays, name);
}

main().catch((err: unknown) => {
  // Error messages come from pg / fs and never include the encryption key.
  process.stderr.write(`[backup] FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
