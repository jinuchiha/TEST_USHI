import type { ClientConfig, CustomTypesConfig } from 'pg';

type Env = Record<string, string | undefined>;

export const PRODUCTION_OVERRIDE_FLAG = '--i-know-this-is-production';

export interface DbTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

export class TargetError extends Error {}

function required(env: Env, key: string): string {
  const v = env[key]?.trim();
  if (!v) throw new TargetError(`${key} is not set`);
  return v;
}

/** Reads a connection from `<prefix>HOST`, `<prefix>PORT`, … (prefix "DB_" = the app's own database). */
export function dbTargetFromEnv(env: Env, prefix: 'DB_' | 'RESTORE_DB_'): DbTarget {
  const port = Number(env[`${prefix}PORT`] || '26257');
  if (!Number.isInteger(port) || port <= 0) throw new TargetError(`${prefix}PORT is invalid`);
  return {
    host: required(env, `${prefix}HOST`),
    port,
    database: required(env, `${prefix}NAME`),
    user: required(env, `${prefix}USER`),
    password: env[`${prefix}PASSWORD`] ?? '',
    ssl: env[`${prefix}SSL`] === 'true',
  };
}

/**
 * Every column value is read as the database's own text representation (no Date/number
 * conversion), so timestamps keep microseconds, numerics keep precision and bigints stay exact.
 * The same text is sent back as untyped parameters on restore and cast by the server.
 */
const RAW_TEXT_TYPES: CustomTypesConfig = {
  getTypeParser: (() => (value: string) => value) as unknown as CustomTypesConfig['getTypeParser'],
};

export function toPgConfig(t: DbTarget): ClientConfig {
  return {
    types: RAW_TEXT_TYPES,
    host: t.host,
    port: t.port,
    database: t.database,
    user: t.user,
    password: t.password,
    ssl: t.ssl ? { rejectUnauthorized: true } : false,
    statement_timeout: 120_000,
  };
}

/** Safe for logs: no user, no password. */
export function describeTarget(t: DbTarget): string {
  return `${t.host}:${t.port}/${t.database}`;
}

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** True when the restore target is the production database (same host and same database name). */
export function isProductionTarget(target: DbTarget, env: Env): boolean {
  const prodHost = norm(env.DB_HOST);
  const prodName = norm(env.DB_NAME);
  return prodHost !== '' && norm(target.host) === prodHost && norm(target.database) === prodName;
}

/** Throws unless the target is clearly not production, or the operator passed the override flag. */
export function assertSafeRestoreTarget(target: DbTarget, env: Env, argv: readonly string[]): void {
  if (isProductionTarget(target, env) && !argv.includes(PRODUCTION_OVERRIDE_FLAG)) {
    throw new TargetError(
      `Refusing to restore: RESTORE_DB_HOST/RESTORE_DB_NAME point at the production database (${describeTarget(target)}). ` +
        `Restore into a separate database, or pass ${PRODUCTION_OVERRIDE_FLAG} if you really mean it.`,
    );
  }
}

export interface RestoreArgs {
  apply: boolean;
  backupDir: string | undefined;
}

export function parseRestoreArgs(argv: readonly string[]): RestoreArgs {
  const positional = argv.filter(a => !a.startsWith('--'));
  const dirFlag = argv.find(a => a.startsWith('--dir='));
  return {
    apply: argv.includes('--apply'),
    backupDir: dirFlag ? dirFlag.slice('--dir='.length) : positional[0],
  };
}
