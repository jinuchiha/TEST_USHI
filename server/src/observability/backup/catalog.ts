import type { ColumnInfo } from './manifest';

/** Minimal slice of pg.Client used here, so this module stays easy to fake in tests. */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export const SCHEMA = 'public';

export async function listTables(db: Queryable): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY table_name`,
    [SCHEMA],
  );
  return rows.map(r => String(r.table_name));
}

/**
 * Columns that can be written back: hidden (CockroachDB rowid) and generated/computed columns
 * are excluded — the database recomputes them. `SELECT *` keeps this portable between
 * PostgreSQL and CockroachDB, whose information_schema.columns differ slightly.
 */
export async function listColumns(db: Queryable, table: string): Promise<ColumnInfo[]> {
  const { rows } = await db.query(
    `SELECT * FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`,
    [SCHEMA, table],
  );
  return rows
    .filter(r => r.is_hidden !== 'YES' && r.is_generated !== 'ALWAYS' && !r.generation_expression)
    .map(r => ({ name: String(r.column_name), type: String(r.data_type) }));
}

export async function primaryKey(db: Queryable, table: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema AND tc.table_name = kcu.table_name
      WHERE tc.table_schema = $1 AND tc.table_name = $2 AND tc.constraint_type = 'PRIMARY KEY'
      ORDER BY kcu.ordinal_position`,
    [SCHEMA, table],
  );
  return rows.map(r => String(r.column_name));
}

export async function foreignKeyEdges(db: Queryable): Promise<{ child: string; parent: string }[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT tc.table_name AS child, ccu.table_name AS parent
       FROM information_schema.table_constraints tc
       JOIN information_schema.constraint_column_usage ccu
         ON tc.constraint_name = ccu.constraint_name AND tc.constraint_schema = ccu.constraint_schema
      WHERE tc.table_schema = $1 AND tc.constraint_type = 'FOREIGN KEY'`,
    [SCHEMA],
  );
  return rows.map(r => ({ child: String(r.child), parent: String(r.parent) }));
}

export async function isCockroach(db: Queryable): Promise<boolean> {
  const { rows } = await db.query('SELECT version() AS v');
  return /cockroach/i.test(String(rows[0]?.v ?? ''));
}
