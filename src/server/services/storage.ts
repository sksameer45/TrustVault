import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class FileStorage {
  constructor(private readonly storageDir: string) {
    fs.mkdirSync(this.storageDir, { recursive: true });
  }

  async saveBuffer(buffer: Buffer): Promise<{ storageKey: string; sha256Hash: string; sizeBytes: number }> {
    const storageKey = crypto.randomUUID();
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
    const targetPath = this.resolveSafePath(storageKey);
    await fs.promises.writeFile(targetPath, buffer);
    return {
      storageKey,
      sha256Hash,
      sizeBytes: buffer.length,
    };
  }

  async readFile(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    return fs.promises.readFile(targetPath);
  }

  async deleteFile(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.promises.unlink(targetPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  private resolveSafePath(storageKey: string): string {
    // Allow only UUID-like safe keys to eliminate any path traversal vector
    if (!/^[a-zA-Z0-9-]+$/.test(storageKey)) {
      throw new Error('Invalid storage key');
    }
    const resolved = path.resolve(this.storageDir, storageKey);
    const root = path.resolve(this.storageDir);
    if (!resolved.startsWith(root + path.sep)) {
      throw new Error('Path traversal rejected');
    }
    return resolved;
  }
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name || 'document');
  return base.replace(/[^\w.\- ()]/g, '_').slice(0, 180) || 'document';
}

/**
 * Neutralize active content types when serving inline previews so uploaded
 * HTML/SVG/XML/JS files cannot execute scripts in the viewer's origin.
 */
export function safeInlineMimeType(mimeType: string): string {
  const lower = (mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
  const dangerous = new Set([
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'text/xml',
    'application/xml',
    'application/javascript',
    'text/javascript',
  ]);
  if (dangerous.has(lower)) {
    return 'text/plain; charset=utf-8';
  }
  return lower || 'application/octet-stream';
}
