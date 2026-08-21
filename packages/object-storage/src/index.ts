import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import { err, ok, wonderError, type Result } from '@wonder/result-types';

export interface StoredObject {
  key: string;
  contentType: string;
  bytes: number;
  checksum: string;
}

export interface ObjectStoragePort {
  put(key: string, content: Uint8Array, contentType: string): Promise<Result<StoredObject>>;
  read(key: string): Promise<Result<{ object: StoredObject; content: Uint8Array }>>;
  delete(key: string): Promise<Result<void>>;
  publicUrl(key: string): string;
}

export class LocalObjectStorage implements ObjectStoragePort {
  private readonly root: string;
  constructor(rootDirectory: string, private readonly baseUrl = '/api/v1/media/objects') {
    this.root = resolve(rootDirectory);
  }

  async put(key: string, content: Uint8Array, contentType: string): Promise<Result<StoredObject>> {
    const safe = this.safePath(key);
    if (!safe.ok) return safe;
    try {
      await mkdir(dirname(safe.value), { recursive: true });
      await writeFile(safe.value, content, { flag: 'wx' }).catch(async error => {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const existing = await readFile(safe.value);
        const incomingHash = createHash('sha256').update(content).digest('hex');
        const existingHash = createHash('sha256').update(existing).digest('hex');
        if (incomingHash !== existingHash) throw new Error('Object key collision.');
      });
      const checksum = createHash('sha256').update(content).digest('hex');
      return ok({ key, contentType, bytes: content.byteLength, checksum });
    } catch {
      return err(wonderError('MEDIA_GENERATION_FAILED', 'Media object could not be stored.', true));
    }
  }

  async read(key: string): Promise<Result<{ object: StoredObject; content: Uint8Array }>> {
    const safe = this.safePath(key);
    if (!safe.ok) return safe;
    try {
      const content = await readFile(safe.value);
      const info = await stat(safe.value);
      return ok({ object: { key, contentType: contentTypeFromKey(key), bytes: info.size, checksum: createHash('sha256').update(content).digest('hex') }, content });
    } catch {
      return err(wonderError('RESOURCE_NOT_FOUND', 'Media object was not found.'));
    }
  }

  async delete(key: string): Promise<Result<void>> {
    const safe = this.safePath(key);
    if (!safe.ok) return safe;
    try { await rm(safe.value, { force: true }); return ok(undefined); }
    catch { return err(wonderError('MEDIA_GENERATION_FAILED', 'Media object could not be deleted.', true)); }
  }

  publicUrl(key: string): string { return `${this.baseUrl}/${encodeURIComponent(key)}`; }

  private safePath(key: string): Result<string> {
    const cleaned = normalize(key).replace(/^[/\\]+/, '');
    const path = resolve(join(this.root, cleaned));
    if (!path.startsWith(`${this.root}/`) && path !== this.root) return err(wonderError('POLICY_DENIED', 'Object path escaped its storage boundary.'));
    return ok(path);
  }
}

function contentTypeFromKey(key: string): string {
  if (key.endsWith('.svg')) return 'image/svg+xml';
  if (key.endsWith('.json')) return 'application/json';
  if (key.endsWith('.vtt')) return 'text/vtt';
  if (key.endsWith('.mp3')) return 'audio/mpeg';
  return 'application/octet-stream';
}
