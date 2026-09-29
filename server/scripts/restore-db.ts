/**
 * Restore (or verify) a backup written by backup-db.ts.
 *
 *   npm run restore:db -- <backup-dir>                 dry run: decrypt + verify everything, write nothing
 *   npm run restore:db -- <backup-dir> --apply         write into the RESTORE_DB_* database
 *
 * Target: RESTORE_DB_HOST, RESTORE_DB_PORT, RESTORE_DB_NAME, RESTORE_DB_USER, RESTORE_DB_PASSWORD,
 * RESTORE_DB_SSL. Refuses when that is the production database (DB_HOST + DB_NAME) unless
 * --i-know-this-is-production is passed. Dry run without RESTORE_DB_HOST only verifies the files;
 * with it, it also checks that every table/column exists in the target.
 *
 * Each file is verified twice before any row is written: sha256 of the file against the manifest,
 * then a full decrypt pass so the AES-GCM auth tag is checked (streaming GCM only authenticates at
 * the end). Rows go in with INSERT … ON CONFLICT DO NOTHING in batches, so a restore can be re-run.
 * Rows rejected by a foreign key (parent not restored yet, self-references) are retried after all
 * tables. Needs BACKUP_ENCRYPTION_KEY. Exits non-zero on any failure. See docs/RUNBOOK-backups.md.
 */
import 'dotenv/config';
import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import { Client } from 'pg';
import { keyFingerprint, parseEncryptionKey } from '../src/observability/backup/crypto';
import { listColumns, listTables, type Queryable } from '../src/observability/backup/catalog';
import { assertSafeRestoreTarget, dbTargetFromEnv, describeTarget, parseRestoreArgs, toPgConfig } from '../src/observability/backup/db-target';
import { MANIFEST_FILE, parseManifest, verifyChecksum, type Manifest, type TableEntry } from '../src/observability/backup/manifest';
import { buildInsert, INSERT_BATCH_SIZE } from '../src/observability/backup/sql';
import { readEncryptedNdjson, type Row } from '../src/observability/backup/stream';

const log = (msg: string) => process.stdout.write(`[restore] ${msg}\n`);
const FK_VIOLATION = '23503';

function readRows(dir: string, entry: TableEntry, key: Buffer): AsyncGenerator<Row> {
  return readEncryptedNdjson(join(dir, entry.file), key, entry.table, entry.iv, entry.authTag);
}

/** Pass 1: authenticate + count, writing nothing. */
async function verifyTable(dir: string, entry: TableEntry, key: Buffer): Promise<void> {
  await verifyChecksum(join(dir, entry.file), entry.sha256);
  let count = 0;
  try {
    for await (const _row of readRows(dir, entry, key)) count++;
  } catch (err) {
    throw new Error(`${entry.table}: decryption/authentication failed (${err instanceof Error ? err.message : String(err)})`);
  }
  if (count !== entry.rowCount) throw new Error(`${entry.table}: ${count} rows in file, manifest says ${entry.rowCount}`);
}

async function checkTargetSchema(db: Queryable, manifest: Manifest, strict: boolean): Promise<Map<string, string[]>> {
  const existing = new Set(await listTables(db));
  const insertColumns = new Map<string, string[]>();
  const problems: string[] = [];
  for (const entry of manifest.tables) {
    if (!existing.has(entry.table)) {
      problems.push(`table "${entry.table}" missing in target`);
      continue;
    }
    const targetCols = new Set((await listColumns(db, entry.table)).map(c => c.name));
    const missing = entry.columns.filter(c => !targetCols.has(c.name)).map(c => c.name);
    if (missing.length > 0) problems.push(`"${entry.table}" lacks column(s) ${missing.join(', ')}`);
    insertColumns.set(entry.table, entry.columns.map(c => c.name).filter(c => targetCols.has(c)));
  }
  problems.forEach(p => log(`schema: ${p}`));
  if (strict && problems.length > 0) throw new Error('target schema does not match the backup; run migrations on the target first');
  return insertColumns;
}

function isFkViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === FK_VIOLATION;
}

interface Deferred {
  table: string;
  columns: string[];
  row: Row;
}

/** Inserts a batch; on a foreign-key violation falls back to row-by-row and defers the rejected rows. */
async function insertBatch(db: Queryable, table: string, columns: string[], rows: Row[], deferred: Deferred[]): Promise<number> {
  try {
    const { text, values } = buildInsert(table, columns, rows);
    const res = (await db.query(text, values)) as { rowCount?: number | null };
    return res.rowCount ?? 0;
  } catch (err) {
    if (!isFkViolation(err)) throw err;
  }
  let inserted = 0;
  for (const row of rows) {
    try {
      const { text, values } = buildInsert(table, columns, [row]);
      inserted += ((await db.query(text, values)) as { rowCount?: number | null }).rowCount ?? 0;
    } catch (err) {
      if (!isFkViolation(err)) throw err;
      deferred.push({ table, columns, row });
    }
  }
  return inserted;
}

async function applyTable(db: Queryable, dir: string, entry: TableEntry, key: Buffer, columns: string[], deferred: Deferred[]): Promise<number> {
  let inserted = 0;
  let batch: Row[] = [];
  for await (const row of readRows(dir, entry, key)) {
    batch.push(row);
    if (batch.length >= INSERT_BATCH_SIZE) {
      inserted += await insertBatch(db, entry.table, columns, batch, deferred);
      batch = [];
    }
  }
  if (batch.length > 0) inserted += await insertBatch(db, entry.table, columns, batch, deferred);
  return inserted;
}

/**
 * Retries deferred rows until none are left or a full pass makes no progress (e.g. a genuinely
 * missing parent). Passes alternate direction, so a parent/child chain in either key order
 * resolves in one or two passes instead of one row per pass.
 */
async function retryDeferred(db: Queryable, initial: Deferred[]): Promise<number> {
  let pending = initial;
  let inserted = 0;
  for (let pass = 1; pending.length > 0; pass++) {
    const stillPending: Deferred[] = [];
    const ordered = pass % 2 === 1 ? [...pending].reverse() : pending;
    for (const d of ordered) inserted += await insertBatch(db, d.table, d.columns, [d.row], stillPending);
    log(`retry pass ${pass}: ${pending.length - stillPending.length} of ${pending.length} deferred rows placed`);
    if (stillPending.length === pending.length) {
      throw new Error(`${pending.length} rows still violate foreign keys (their parent rows are not in the backup or the target)`);
    }
    pending = stillPending;
  }
  return inserted;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const args = parseRestoreArgs(argv);
  if (!args.backupDir) throw new Error('usage: npm run restore:db -- <backup-dir> [--apply] [--i-know-this-is-production]');
  const dir = resolve(args.backupDir);
  const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
  const manifest = parseManifest(JSON.parse(await fs.readFile(join(dir, MANIFEST_FILE), 'utf8')));
  if (manifest.encryption.keyFingerprint !== keyFingerprint(key)) {
    throw new Error('BACKUP_ENCRYPTION_KEY is not the key this backup was made with (fingerprint mismatch)');
  }
  log(`backup ${manifest.createdAt}: ${manifest.tables.length} tables, mode ${args.apply ? 'APPLY' : 'dry-run'}`);

  const wantsTarget = args.apply || Boolean(process.env.RESTORE_DB_HOST?.trim());
  const target = wantsTarget ? dbTargetFromEnv(process.env, 'RESTORE_DB_') : null;
  if (target) assertSafeRestoreTarget(target, process.env, argv);

  const byName = new Map(manifest.tables.map(t => [t.table, t]));
  const ordered = manifest.restoreOrder.map(name => byName.get(name)!);
  for (const entry of ordered) {
    await verifyTable(dir, entry, key);
    log(`verified ${entry.table}: ${entry.rowCount} rows, checksum + auth tag OK`);
  }
  if (!target) {
    log('dry run complete (no RESTORE_DB_HOST: files verified, target not checked)');
    return;
  }

  const db = new Client(toPgConfig(target));
  await db.connect();
  log(`connected to target ${describeTarget(target)}`);
  try {
    const insertColumns = await checkTargetSchema(db, manifest, args.apply);
    if (!args.apply) {
      log('dry run complete: files verified and target schema checked. Re-run with --apply to write.');
      return;
    }
    const deferred: Deferred[] = [];
    let total = 0;
    for (const entry of ordered) {
      const inserted = await applyTable(db, dir, entry, key, insertColumns.get(entry.table) ?? [], deferred);
      total += inserted;
      log(`${entry.table}: ${inserted} inserted, ${entry.rowCount - inserted} skipped/deferred`);
    }
    if (deferred.length > 0) total += await retryDeferred(db, deferred);
    log(`restore complete: ${total} rows inserted`);
  } finally {
    await db.end().catch(() => undefined);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`[restore] FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
