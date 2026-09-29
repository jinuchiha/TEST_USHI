import { randomBytes } from 'crypto';
import { mkdtempSync, promises as fs, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { BackupKeyError, decryptBuffer, encryptBuffer, keyFingerprint, parseEncryptionKey } from './crypto';
import { assertSafeRestoreTarget, dbTargetFromEnv, isProductionTarget, parseRestoreArgs, PRODUCTION_OVERRIDE_FLAG, TargetError } from './db-target';
import { ChecksumMismatchError, ManifestError, parseManifest, sha256Hex, tableFileName, verifyChecksum } from './manifest';
import { backupDirName, parseBackupDirName, parseRetentionDays, selectBackupsToPrune } from './retention';
import { buildInsert, buildPageQuery, orderByDependencies, quoteIdent } from './sql';
import { readEncryptedNdjson, toNdjson, writeEncryptedNdjson } from './stream';

const key = randomBytes(32);
const keyB64 = key.toString('base64');

describe('parseEncryptionKey', () => {
  it('accepts a 32-byte base64 key', () => {
    expect(parseEncryptionKey(keyB64).equals(key)).toBe(true);
  });

  it.each([[undefined], [''], ['not base64 !!'], [randomBytes(16).toString('base64')]])('rejects %p without echoing it', raw => {
    let message = '';
    try {
      parseEncryptionKey(raw);
    } catch (e) {
      expect(e).toBeInstanceOf(BackupKeyError);
      message = (e as Error).message;
    }
    expect(message).not.toBe('');
    if (raw) expect(message).not.toContain(raw);
  });

  it('fingerprints without revealing the key', () => {
    const fp = keyFingerprint(key);
    expect(fp).toMatch(/^[0-9a-f]{16}$/);
    expect(keyB64).not.toContain(fp);
    expect(keyFingerprint(randomBytes(32))).not.toBe(fp);
  });
});

describe('AES-256-GCM', () => {
  const plain = Buffer.from('{"cnic":"35202-1234567-1"}\n');

  it('round-trips and does not leak plaintext', () => {
    const blob = encryptBuffer(plain, key, 'debtors');
    expect(blob.ciphertext.includes(Buffer.from('35202'))).toBe(false);
    expect(decryptBuffer(blob, key, 'debtors').equals(plain)).toBe(true);
  });

  it('uses a fresh IV per file', () => {
    expect(encryptBuffer(plain, key, 't').iv).not.toBe(encryptBuffer(plain, key, 't').iv);
  });

  it('detects a modified ciphertext byte', () => {
    const blob = encryptBuffer(plain, key, 'debtors');
    const tampered = Buffer.from(blob.ciphertext);
    tampered[0] ^= 0x01;
    expect(() => decryptBuffer({ ...blob, ciphertext: tampered }, key, 'debtors')).toThrow();
  });

  it('detects a modified auth tag', () => {
    const blob = encryptBuffer(plain, key, 'debtors');
    const tag = Buffer.from(blob.authTag, 'base64');
    tag[0] ^= 0x01;
    expect(() => decryptBuffer({ ...blob, authTag: tag.toString('base64') }, key, 'debtors')).toThrow();
  });

  it('rejects the wrong key and a file swapped between tables', () => {
    const blob = encryptBuffer(plain, key, 'debtors');
    expect(() => decryptBuffer(blob, randomBytes(32), 'debtors')).toThrow();
    expect(() => decryptBuffer(blob, key, 'users')).toThrow();
  });
});

describe('encrypted NDJSON streams', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crm-backup-test-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  async function* pages(): AsyncGenerator<string> {
    for (let p = 0; p < 3; p++) {
      const rows = Array.from({ length: 1000 }, (_, i) => ({ id: String(p * 1000 + i), name: `Débiteur ${i} ✓`, extra: 'dropped' }));
      yield toNdjson(rows, ['id', 'name']);
    }
  }

  const collect = async (gen: AsyncGenerator<Record<string, unknown>>) => {
    const out: Record<string, unknown>[] = [];
    for await (const r of gen) out.push(r);
    return out;
  };

  it('writes, checksums and reads back every row', async () => {
    const file = join(dir, 't.enc');
    const written = await writeEncryptedNdjson(pages(), file, key, 't');
    expect(written.sha256).toBe(sha256Hex(await fs.readFile(file)));
    await expect(verifyChecksum(file, written.sha256)).resolves.toBeUndefined();
    const rows = await collect(readEncryptedNdjson(file, key, 't', written.iv, written.authTag));
    expect(rows).toHaveLength(3000);
    expect(rows[2999]).toEqual({ id: '2999', name: 'Débiteur 999 ✓' });
  });

  it('fails verification and decryption after tampering', async () => {
    const file = join(dir, 't.enc');
    const written = await writeEncryptedNdjson(pages(), file, key, 't');
    const bytes = await fs.readFile(file);
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    await fs.writeFile(file, bytes);
    await expect(verifyChecksum(file, written.sha256)).rejects.toBeInstanceOf(ChecksumMismatchError);
    await expect(collect(readEncryptedNdjson(file, key, 't', written.iv, written.authTag))).rejects.toThrow();
  });

  it('fails decryption with a forged auth tag even when the checksum is updated', async () => {
    const file = join(dir, 't.enc');
    const written = await writeEncryptedNdjson(pages(), file, key, 't');
    const badTag = randomBytes(16).toString('base64');
    await expect(collect(readEncryptedNdjson(file, key, 't', written.iv, badTag))).rejects.toThrow();
  });

  it('refuses to overwrite an existing file', async () => {
    const file = join(dir, 't.enc');
    await fs.writeFile(file, 'x');
    await expect(writeEncryptedNdjson(pages(), file, key, 't')).rejects.toThrow(/EEXIST/);
  });
});

describe('tableFileName', () => {
  it('makes unsafe table names portable and unique', () => {
    expect(tableFileName('users', 0)).toBe('000-users.ndjson.gz.enc');
    expect(tableFileName('../We"ird:Name', 12)).toBe('012-___We_ird_Name.ndjson.gz.enc');
  });
});

describe('parseManifest', () => {
  const entry = { table: 'users', file: 'users.ndjson.gz.enc', rowCount: 2, sha256: 'a'.repeat(64), bytes: 10, iv: 'aa', authTag: 'bb', primaryKey: ['id'], columns: [{ name: 'id', type: 'uuid' }] };
  const valid = { formatVersion: 1, createdAt: 'x', database: 'db', encryption: { algorithm: 'aes-256-gcm', keyFingerprint: 'f' }, compression: 'gzip', rowFormat: 'ndjson', restoreOrder: ['users'], tables: [entry] };

  it('accepts a valid manifest', () => {
    expect(parseManifest(valid).tables[0].table).toBe('users');
  });

  it.each([
    ['wrong version', { ...valid, formatVersion: 2 }],
    ['bad checksum', { ...valid, tables: [{ ...entry, sha256: 'xyz' }] }],
    ['path traversal in file', { ...valid, tables: [{ ...entry, file: '../../etc/passwd' }] }],
    ['negative row count', { ...valid, tables: [{ ...entry, rowCount: -1 }] }],
    ['restoreOrder mismatch', { ...valid, restoreOrder: ['users', 'cases'] }],
    ['not an object', null],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseManifest(raw)).toThrow(ManifestError);
  });
});

describe('retention', () => {
  const now = new Date('2026-09-29T02:00:00.000Z');

  it('round-trips directory names', () => {
    const name = backupDirName(now);
    expect(name).toBe('2026-09-29T02-00-00-000Z');
    expect(parseBackupDirName(name)?.toISOString()).toBe(now.toISOString());
    expect(parseBackupDirName(`${name}.partial`)?.toISOString()).toBe(now.toISOString());
    expect(parseBackupDirName('notes')).toBeNull();
  });

  it('prunes only timestamped dirs strictly older than the window, never the current one', () => {
    const names = [
      '2026-09-15T01-59-59-999Z', // 14 days + 1ms old -> prune
      '2026-09-15T02-00-00-000Z', // exactly 14 days -> keep
      '2026-09-28T02-00-00-000Z',
      '2026-08-01T00-00-00-000Z.partial', // stale partial -> prune
      'important-notes',
      '2020-01-01T00-00-00-000Z', // would be pruned, but is the one we keep
    ];
    expect(selectBackupsToPrune(names, now, 14, '2020-01-01T00-00-00-000Z')).toEqual(['2026-09-15T01-59-59-999Z', '2026-08-01T00-00-00-000Z.partial']);
  });

  it('parses BACKUP_RETENTION_DAYS', () => {
    expect(parseRetentionDays(undefined)).toBe(14);
    expect(parseRetentionDays('30')).toBe(30);
    expect(() => parseRetentionDays('0')).toThrow();
    expect(() => parseRetentionDays('abc')).toThrow();
  });
});

describe('restore target guard', () => {
  const prodEnv = { DB_HOST: 'prod.cockroachlabs.cloud', DB_NAME: 'defaultdb' };
  const restoreEnv = (host: string, name: string) => ({ ...prodEnv, RESTORE_DB_HOST: host, RESTORE_DB_NAME: name, RESTORE_DB_USER: 'u' });

  it('refuses the production database', () => {
    const target = dbTargetFromEnv(restoreEnv('PROD.cockroachlabs.cloud ', 'DefaultDB'), 'RESTORE_DB_');
    expect(isProductionTarget(target, prodEnv)).toBe(true);
    expect(() => assertSafeRestoreTarget(target, prodEnv, ['--apply'])).toThrow(TargetError);
  });

  it('allows production only with the explicit flag', () => {
    const target = dbTargetFromEnv(restoreEnv('prod.cockroachlabs.cloud', 'defaultdb'), 'RESTORE_DB_');
    expect(() => assertSafeRestoreTarget(target, prodEnv, ['--apply', PRODUCTION_OVERRIDE_FLAG])).not.toThrow();
  });

  it('allows another database on the same cluster, or another host', () => {
    expect(() => assertSafeRestoreTarget(dbTargetFromEnv(restoreEnv('prod.cockroachlabs.cloud', 'restore_check'), 'RESTORE_DB_'), prodEnv, [])).not.toThrow();
    expect(() => assertSafeRestoreTarget(dbTargetFromEnv(restoreEnv('localhost', 'defaultdb'), 'RESTORE_DB_'), prodEnv, [])).not.toThrow();
  });

  it('requires explicit RESTORE_DB_* variables (never falls back to DB_*)', () => {
    expect(() => dbTargetFromEnv({ ...prodEnv, DB_USER: 'u' }, 'RESTORE_DB_')).toThrow(/RESTORE_DB_HOST/);
  });

  it('parses arguments, dry run by default', () => {
    expect(parseRestoreArgs(['backups/x'])).toEqual({ apply: false, backupDir: 'backups/x' });
    expect(parseRestoreArgs(['--apply', 'backups/x'])).toEqual({ apply: true, backupDir: 'backups/x' });
    expect(parseRestoreArgs(['--dir=y'])).toEqual({ apply: false, backupDir: 'y' });
  });
});

describe('sql builders', () => {
  it('quotes identifiers', () => {
    expect(quoteIdent('we"ird')).toBe('"we""ird"');
  });

  it('builds keyset page queries', () => {
    expect(buildPageQuery('cases', ['id', 'status'], ['id'], { hasCursor: false })).toBe('SELECT "id", "status" FROM "cases" ORDER BY "id" LIMIT 5000');
    expect(buildPageQuery('t', ['a'], ['k1', 'k2'], { hasCursor: true, asOfSystemTime: '123.456' })).toBe(
      `SELECT "a", "k1", "k2" FROM "t" AS OF SYSTEM TIME '123.456' WHERE ("k1", "k2") > ($1, $2) ORDER BY "k1", "k2" LIMIT 5000`,
    );
    expect(() => buildPageQuery('t', ['a'], ['a'], { hasCursor: false, asOfSystemTime: "1'; DROP" })).toThrow();
    expect(() => buildPageQuery('t', ['a'], [], { hasCursor: false })).toThrow();
  });

  it('builds parameterised idempotent inserts', () => {
    expect(buildInsert('t', ['a', 'b'], [{ a: 1, b: null }, { a: 2 }])).toEqual({
      text: 'INSERT INTO "t" ("a", "b") VALUES ($1, $2), ($3, $4) ON CONFLICT DO NOTHING',
      values: [1, null, 2, null],
    });
  });

  it('orders parents before children, tolerating self-references and cycles', () => {
    const order = orderByDependencies(
      ['payments', 'cases', 'users', 'debtors', 'a', 'b'],
      [
        { child: 'cases', parent: 'debtors' },
        { child: 'cases', parent: 'users' },
        { child: 'payments', parent: 'cases' },
        { child: 'users', parent: 'users' },
        { child: 'a', parent: 'b' },
        { child: 'b', parent: 'a' },
      ],
    );
    expect(order).toHaveLength(6);
    expect(order.indexOf('debtors')).toBeLessThan(order.indexOf('cases'));
    expect(order.indexOf('users')).toBeLessThan(order.indexOf('cases'));
    expect(order.indexOf('cases')).toBeLessThan(order.indexOf('payments'));
  });
});
