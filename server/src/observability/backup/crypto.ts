import { createCipheriv, createDecipheriv, createHash, randomBytes, type CipherGCM, type DecipherGCM } from 'crypto';

/**
 * AES-256-GCM for backup files. Each file gets a fresh random 96-bit IV; the 128-bit auth tag
 * and the IV are stored (base64) in manifest.json. The table name is bound in as AAD, so an
 * encrypted file cannot be swapped for another table's file without failing authentication.
 */
export const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class BackupKeyError extends Error {}

/** Decodes BACKUP_ENCRYPTION_KEY. Error messages never include the key material. */
export function parseEncryptionKey(raw: string | undefined): Buffer {
  if (!raw || !raw.trim()) {
    throw new BackupKeyError('BACKUP_ENCRYPTION_KEY is not set. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
  }
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    throw new BackupKeyError('BACKUP_ENCRYPTION_KEY must be base64.');
  }
  const key = Buffer.from(trimmed, 'base64');
  if (key.length !== KEY_BYTES) {
    throw new BackupKeyError(`BACKUP_ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes (got ${key.length}).`);
  }
  return key;
}

/** Short, non-reversible identifier of the key so a restore can tell "wrong key" from "corrupt file". */
export function keyFingerprint(key: Buffer): string {
  return createHash('sha256').update('crm-backup-key-id:').update(key).digest('hex').slice(0, 16);
}

export function aadFor(table: string): Buffer {
  return Buffer.from(`crm-backup:v1:${table}`, 'utf8');
}

export function createEncryptor(key: Buffer, table: string): { cipher: CipherGCM; iv: Buffer } {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(aadFor(table));
  return { cipher, iv };
}

export function createDecryptor(key: Buffer, table: string, ivB64: string, authTagB64: string): DecipherGCM {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'));
  decipher.setAAD(aadFor(table));
  decipher.setAuthTag(Buffer.from(authTagB64, 'base64'));
  return decipher;
}

export interface EncryptedBlob {
  ciphertext: Buffer;
  iv: string;
  authTag: string;
}

/** In-memory variant (tests, small payloads). The scripts use the streaming encryptor. */
export function encryptBuffer(plain: Buffer, key: Buffer, table: string): EncryptedBlob {
  const { cipher, iv } = createEncryptor(key, table);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { ciphertext, iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

/** Throws if the key, IV, table (AAD), tag or ciphertext do not match — GCM authentication. */
export function decryptBuffer(blob: EncryptedBlob, key: Buffer, table: string): Buffer {
  const decipher = createDecryptor(key, table, blob.iv, blob.authTag);
  return Buffer.concat([decipher.update(blob.ciphertext), decipher.final()]);
}
