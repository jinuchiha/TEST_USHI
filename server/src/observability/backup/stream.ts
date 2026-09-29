import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { createGunzip, createGzip } from 'zlib';
import { createDecryptor, createEncryptor } from './crypto';

export type Row = Record<string, unknown>;

export interface WrittenFile {
  sha256: string;
  bytes: number;
  iv: string;
  authTag: string;
}

/**
 * NDJSON chunks -> gzip -> AES-256-GCM -> file, in constant memory. The sha256 is taken over the
 * encrypted bytes exactly as written. The file is created exclusively (fails if it exists), mode 0600.
 */
export async function writeEncryptedNdjson(chunks: AsyncIterable<string>, filePath: string, key: Buffer, table: string): Promise<WrittenFile> {
  const { cipher, iv } = createEncryptor(key, table);
  const hash = createHash('sha256');
  let bytes = 0;
  const tap = new Transform({
    transform(chunk: Buffer, _enc, done) {
      hash.update(chunk);
      bytes += chunk.length;
      done(null, chunk);
    },
  });
  await pipeline(Readable.from(chunks), createGzip(), cipher, tap, createWriteStream(filePath, { flags: 'wx', mode: 0o600 }));
  return { sha256: hash.digest('hex'), bytes, iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

/**
 * file -> AES-256-GCM decrypt -> gunzip -> rows. GCM authenticates only when the stream ends,
 * so a caller must not act on rows (e.g. write them to a database) until one full pass over the
 * file completed without throwing. Throws on a wrong key, wrong table, modified bytes or tag.
 */
export async function* readEncryptedNdjson(filePath: string, key: Buffer, table: string, iv: string, authTag: string): AsyncGenerator<Row> {
  const gunzip = createGunzip();
  gunzip.setEncoding('utf8');
  // pipeline() destroys every stage on error, which also makes the for-await below throw.
  // Its own outcome is awaited at the end so no failure can go unnoticed.
  const done = pipeline(createReadStream(filePath), createDecryptor(key, table, iv, authTag), gunzip).then(
    () => null,
    (err: unknown) => err,
  );
  let pending = '';
  for await (const chunk of gunzip as AsyncIterable<string>) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim() !== '') yield JSON.parse(line) as Row;
    }
  }
  const failure = await done;
  if (failure) throw failure;
  if (pending.trim() !== '') yield JSON.parse(pending) as Row;
}

/** One NDJSON chunk for a page of rows, keeping only (and all of) the listed columns. */
export function toNdjson(rows: readonly Row[], columns: readonly string[]): string {
  return rows.map(row => JSON.stringify(Object.fromEntries(columns.map(c => [c, row[c] ?? null])))).join('\n') + '\n';
}
