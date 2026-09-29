import { GENESIS_HASH, ChainedFields, canonicalJson, chainHash, toStoredJson, toStoredText } from './hash-chain';

/** Mimics Postgres jsonb output: keys re-ordered (shorter first, then bytewise), JSON round trip. */
function jsonbRoundTrip(value: unknown): unknown {
  const reorder = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(reorder);
    if (v && typeof v === 'object') {
      const keys = Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
      return Object.fromEntries(keys.map(k => [k, reorder((v as Record<string, unknown>)[k])]));
    }
    return v;
  };
  return reorder(JSON.parse(JSON.stringify(value)));
}

const fields = (over: Partial<ChainedFields> = {}): ChainedFields => ({
  seq: 1,
  occurredAt: '2026-09-29T10:00:00.123Z',
  actorId: '11111111-1111-4111-8111-111111111111',
  actorRole: 'ADMIN',
  actorName: 'Zul',
  action: 'case.view',
  entityType: 'cases',
  entityId: 'abc',
  caseId: null,
  outcome: 'success',
  ip: '10.0.0.1',
  userAgent: 'jest',
  details: { status: 200, body: { b: 1, a: [3, { z: 'x', y: null }] } },
  ...over,
});

describe('canonicalJson', () => {
  it('is stable under key reordering at every level', () => {
    const a = { b: 1, a: { d: [1, { y: 2, x: 1 }], c: 'x' } };
    const b = { a: { c: 'x', d: [1, { x: 1, y: 2 }] }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe('{"a":{"c":"x","d":[1,{"x":1,"y":2}]},"b":1}');
  });

  it('keeps array order significant', () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it('drops undefined object members like JSON.stringify', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('encodes primitives and unicode like JSON.stringify', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson('مرحبا ✓ 😀')).toBe(JSON.stringify('مرحبا ✓ 😀'));
    expect(canonicalJson({ 'ключ': 1.5 })).toBe('{"ключ":1.5}');
  });
});

describe('chainHash', () => {
  it('is deterministic and a 64-char hex digest', () => {
    const h = chainHash(GENESIS_HASH, fields());
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(chainHash(GENESIS_HASH, fields())).toBe(h);
  });

  it('changes with the previous hash and with any field', () => {
    const h = chainHash(GENESIS_HASH, fields());
    expect(chainHash('1'.repeat(64), fields())).not.toBe(h);
    expect(chainHash(GENESIS_HASH, fields({ outcome: 'denied' }))).not.toBe(h);
    expect(chainHash(GENESIS_HASH, fields({ details: { status: 201 } }))).not.toBe(h);
  });

  it('survives a jsonb-like round trip of details', () => {
    const original = fields({ details: toStoredJson({ z: 1, a: { y: [1, 2.5, -3], x: 'é' }, big: 12345678901234, f: 0.1 }) });
    const reread = { ...original, details: jsonbRoundTrip(original.details) as Record<string, unknown> };
    expect(chainHash(GENESIS_HASH, reread)).toBe(chainHash(GENESIS_HASH, original));
  });
});

describe('toStoredJson', () => {
  it('turns values jsonb cannot keep into what it gives back', () => {
    const when = new Date('2026-01-02T03:04:05.006Z');
    expect(toStoredJson({ when, nan: NaN, inf: Infinity, u: undefined, neg: -0, arr: [undefined] })).toEqual({
      when: '2026-01-02T03:04:05.006Z',
      nan: null,
      inf: null,
      neg: 0,
      arr: [null],
    });
  });

  it('returns null for null/undefined', () => {
    expect(toStoredJson(null)).toBeNull();
    expect(toStoredJson(undefined)).toBeNull();
  });

  it('removes NUL bytes and lone surrogates, in values and keys', () => {
    expect(toStoredJson({ 'k\u0000': 'a\u0000b\uD800c 😀' })).toEqual({ k: 'ab\uFFFDc 😀' });
  });
});

describe('toStoredText', () => {
  it('keeps valid surrogate pairs and replaces lone ones', () => {
    expect(toStoredText('😀')).toBe('😀');
    expect(toStoredText('x\uDC00')).toBe('x\uFFFD');
    expect(toStoredText('😀'.slice(0, 1))).toBe('\uFFFD');
  });
});
