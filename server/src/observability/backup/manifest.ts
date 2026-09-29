import { createHash } from 'crypto';
import { createReadStream } from 'fs';

export const MANIFEST_FILE = 'manifest.json';
export const FORMAT_VERSION = 1;

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface TableEntry {
  table: string;
  /** File name relative to the backup directory. */
  file: string;
  rowCount: number;
  /** sha256 (hex) of the encrypted file exactly as stored on disk. */
  sha256: string;
  bytes: number;
  iv: string;
  authTag: string;
  primaryKey: string[];
  /** Schema version of this table at backup time. */
  columns: ColumnInfo[];
}

export interface Manifest {
  formatVersion: number;
  createdAt: string;
  database: string;
  encryption: { algorithm: string; keyFingerprint: string };
  compression: 'gzip';
  rowFormat: 'ndjson';
  /** Parents before children (foreign-key order); restore follows this order. */
  restoreOrder: string[];
  tables: TableEntry[];
}

export class ManifestError extends Error {}

/** Portable file name: position prefix keeps it unique, anything outside [A-Za-z0-9_-] becomes '_'. */
export function tableFileName(table: string, index: number): string {
  const slug = table.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
  return `${String(index).padStart(3, '0')}-${slug}.ndjson.gz.enc`;
}

function isString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

/** Validates an untrusted, parsed manifest.json. Throws ManifestError describing the first problem. */
export function parseManifest(raw: unknown): Manifest {
  if (typeof raw !== 'object' || raw === null) throw new ManifestError('manifest is not an object');
  const m = raw as Record<string, unknown>;
  if (m.formatVersion !== FORMAT_VERSION) throw new ManifestError(`unsupported formatVersion ${String(m.formatVersion)}`);
  if (!Array.isArray(m.tables)) throw new ManifestError('manifest.tables missing');
  const enc = m.encryption as Record<string, unknown> | undefined;
  if (!enc || enc.algorithm !== 'aes-256-gcm' || !isString(enc.keyFingerprint)) throw new ManifestError('manifest.encryption invalid');
  const tables = m.tables.map((t, i): TableEntry => {
    const e = t as Record<string, unknown>;
    const ok =
      isString(e.table) &&
      isString(e.file) &&
      !/[\\/]|\.\./.test(e.file as string) &&
      Number.isInteger(e.rowCount) &&
      (e.rowCount as number) >= 0 &&
      isString(e.sha256) &&
      /^[0-9a-f]{64}$/.test(e.sha256 as string) &&
      isString(e.iv) &&
      isString(e.authTag) &&
      Array.isArray(e.columns) &&
      Array.isArray(e.primaryKey);
    if (!ok) throw new ManifestError(`manifest.tables[${i}] invalid`);
    return e as unknown as TableEntry;
  });
  const names = new Set(tables.map(t => t.table));
  const order = Array.isArray(m.restoreOrder) ? (m.restoreOrder as unknown[]).filter(isString) : tables.map(t => t.table);
  if (order.some(t => !names.has(t)) || order.length !== names.size) throw new ManifestError('manifest.restoreOrder does not match tables');
  return { ...(m as unknown as Manifest), tables, restoreOrder: order };
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Streams a file through sha256 (constant memory). */
export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(filePath)
      .on('error', reject)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

export class ChecksumMismatchError extends Error {}

/** Throws ChecksumMismatchError when the file on disk differs from what the manifest recorded. */
export async function verifyChecksum(filePath: string, expectedSha256: string): Promise<void> {
  const actual = await sha256File(filePath);
  if (actual !== expectedSha256) {
    throw new ChecksumMismatchError(`checksum mismatch for ${filePath}: manifest ${expectedSha256.slice(0, 12)}…, file ${actual.slice(0, 12)}…`);
  }
}
