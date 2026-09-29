/**
 * Backup directories are named from the ISO timestamp with ':' and '.' replaced by '-'
 * (Windows forbids ':' in file names): 2026-09-29T02-00-00-000Z. A run in progress
 * writes to "<name>.partial" and renames on success.
 */
const DIR_NAME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(\.partial)?$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RETENTION_DAYS = 14;

export function backupDirName(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

/** Returns the timestamp encoded in a backup directory name, or null for anything else. */
export function parseBackupDirName(name: string): Date | null {
  const m = DIR_NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, ms] = m;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseRetentionDays(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_RETENTION_DAYS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`BACKUP_RETENTION_DAYS must be a positive integer (got "${raw}")`);
  return n;
}

/**
 * Which directory names to delete: only names that parse as backup timestamps, strictly older
 * than `retentionDays` before `now`, and never `keep` (the backup that was just written).
 * Unrelated files and folders in BACKUP_DIR are never touched.
 */
export function selectBackupsToPrune(names: readonly string[], now: Date, retentionDays: number, keep?: string): string[] {
  const cutoff = now.getTime() - retentionDays * DAY_MS;
  return names.filter(name => {
    if (name === keep) return false;
    const ts = parseBackupDirName(name);
    return ts !== null && ts.getTime() < cutoff;
  });
}
