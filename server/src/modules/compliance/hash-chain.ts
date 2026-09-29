import { createHash } from 'crypto';

/**
 * Tamper evidence for the compliance trail: every event's hash covers its own content plus the previous
 * event's hash. Editing, deleting or reordering any stored row breaks every hash after it.
 *
 * The hash is computed from the values *as they will be read back from the database*, otherwise verify()
 * reports tampering on untouched rows. See toStoredText / toStoredJson.
 */
export const GENESIS_HASH = '0'.repeat(64);

export interface ChainedFields {
  seq: number;
  occurredAt: string; // ISO-8601, millisecond precision
  actorId: string | null;
  actorRole: string | null;
  actorName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  caseId: string | null;
  outcome: string;
  ip: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Text as Postgres/CockroachDB will return it: NUL bytes are rejected by text/jsonb (the insert would fail and
 * the event be lost), and lone UTF-16 surrogates are stored as U+FFFD (so the re-read value would not hash
 * the same). Both are normalised before hashing.
 */
export function toStoredText(s: string): string {
  return s.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD');
}

function sanitizeDeep(value: unknown): unknown {
  if (typeof value === 'string') return toStoredText(value);
  if (Array.isArray(value)) return value.map(sanitizeDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[toStoredText(k)] = sanitizeDeep(v);
    return out;
  }
  return value;
}

/**
 * The details object as the jsonb column will give it back: JSON round trip (Dates -> ISO strings, toJSON()
 * honoured, undefined dropped, NaN/Infinity -> null, -0 -> 0) plus text sanitising. Throws on BigInt / cycles.
 */
export function toStoredJson(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  const json = JSON.stringify(value);
  if (json === undefined) return null;
  return sanitizeDeep(JSON.parse(json)) as Record<string, unknown> | null;
}

/** JSON with object keys sorted at every level, so jsonb's key reordering cannot change the hash. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function chainHash(prevHash: string, fields: ChainedFields): string {
  return createHash('sha256').update(`${prevHash}|${canonicalJson(fields)}`).digest('hex');
}
