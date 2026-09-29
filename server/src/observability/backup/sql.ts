/** SQL builders shared by backup-db.ts and restore-db.ts. Identifiers come from the catalog or the manifest and are always quoted. */

export const PAGE_SIZE = 5000;
export const INSERT_BATCH_SIZE = 500;

export function quoteIdent(name: string): string {
  if (!name || name.includes('\0')) throw new Error('invalid identifier');
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Keyset pagination: `WHERE (pk1, pk2) > ($1, $2) ORDER BY pk1, pk2 LIMIT n` — constant cost
 * per page regardless of table size, unlike OFFSET. The key columns are always selected.
 */
export interface PageQueryOptions {
  hasCursor: boolean;
  pageSize?: number;
  /** CockroachDB snapshot: every page reads the same point in time (AS OF SYSTEM TIME). */
  asOfSystemTime?: string;
}

export function buildPageQuery(table: string, columns: readonly string[], keyColumns: readonly string[], options: PageQueryOptions): string {
  const { hasCursor, pageSize = PAGE_SIZE, asOfSystemTime } = options;
  if (keyColumns.length === 0) throw new Error(`table ${table} has no primary key`);
  if (asOfSystemTime !== undefined && !/^\d+(\.\d+)?$/.test(asOfSystemTime)) throw new Error('invalid AS OF SYSTEM TIME value');
  const aost = asOfSystemTime ? ` AS OF SYSTEM TIME '${asOfSystemTime}'` : '';
  const selected = [...new Set([...columns, ...keyColumns])].map(quoteIdent).join(', ');
  const keys = keyColumns.map(quoteIdent);
  const where = hasCursor ? ` WHERE (${keys.join(', ')}) > (${keys.map((_, i) => `$${i + 1}`).join(', ')})` : '';
  return `SELECT ${selected} FROM ${quoteIdent(table)}${aost}${where} ORDER BY ${keys.join(', ')} LIMIT ${Math.floor(pageSize)}`;
}

/** Multi-row INSERT … ON CONFLICT DO NOTHING (idempotent: re-running a restore skips existing rows). */
export function buildInsert(table: string, columns: readonly string[], rows: readonly Record<string, unknown>[]): { text: string; values: unknown[] } {
  if (columns.length === 0 || rows.length === 0) throw new Error('buildInsert needs columns and rows');
  const values: unknown[] = [];
  const tuples = rows.map(row => {
    const placeholders = columns.map(col => {
      values.push(row[col] ?? null);
      return `$${values.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });
  return {
    text: `INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) VALUES ${tuples.join(', ')} ON CONFLICT DO NOTHING`,
    values,
  };
}

/**
 * Orders tables so referenced (parent) tables come before referencing (child) tables.
 * Self-references are ignored; tables caught in a cycle are appended in name order
 * (restore-db retries rows that fail on a foreign key after the first pass).
 */
export function orderByDependencies(tables: readonly string[], edges: ReadonlyArray<{ child: string; parent: string }>): string[] {
  const known = new Set(tables);
  const parents = new Map<string, Set<string>>(tables.map(t => [t, new Set<string>()]));
  for (const { child, parent } of edges) {
    if (child !== parent && known.has(child) && known.has(parent)) parents.get(child)!.add(parent);
  }
  const done: string[] = [];
  const placed = new Set<string>();
  let remaining = [...tables].sort();
  while (remaining.length > 0) {
    const ready = remaining.filter(t => [...parents.get(t)!].every(p => placed.has(p)));
    const batch = ready.length > 0 ? ready : [remaining[0]];
    batch.forEach(t => {
      done.push(t);
      placed.add(t);
    });
    remaining = remaining.filter(t => !placed.has(t));
  }
  return done;
}
