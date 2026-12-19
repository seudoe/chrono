/**
 * SQLite keeps its data in files, and a host that wipes its disk wipes them too. So the files are
 * copied to file storage every few minutes and when the server is told to stop, and a start with
 * no file asks storage for the last copy first. Up to one interval of changes can be lost.
 */
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { log } from '../log.js';
import { copyDatabase } from './sqlite.js';
import type { Blobs } from './types.js';

const keyOf = (file: string): string => `backups/${file}.gz`;

/** Puts back every file that is missing here and has a copy. */
export async function restoreMissing(
  dataDir: string,
  blobs: Blobs,
  files: readonly string[],
): Promise<string[]> {
  const restored: string[] = [];
  for (const file of files) {
    const path = join(dataDir, file);
    if (existsSync(path)) continue;
    const copy = await blobs.get(keyOf(file));
    if (copy === undefined) continue;
    await writeFile(path, gunzipSync(copy), { mode: 0o600 });
    restored.push(file);
  }
  return restored;
}

/** What tells whether a file changed since the last copy. */
async function fingerprint(path: string): Promise<string> {
  const parts: string[] = [];
  for (const suffix of ['', '-wal']) {
    try {
      const s = await stat(path + suffix);
      parts.push(`${String(s.size)}:${String(s.mtimeMs)}`);
    } catch {
      parts.push('-');
    }
  }
  return parts.join('|');
}

/** Copies of the SQLite files in file storage. */
export interface Backups {
  /** Copies what changed; a call while another runs waits for it. Resolves to the files copied. */
  now(): Promise<number>;
  /** Every `minutes`, until the returned function is called. */
  every(minutes: number): () => void;
}

export function backups(dataDir: string, blobs: Blobs, files: readonly string[]): Backups {
  const seen = new Map<string, string>();
  let running: Promise<number> | undefined;

  const once = async (): Promise<number> => {
    let copied = 0;
    const scratch = await mkdtemp(join(tmpdir(), 'synqroy-backup-'));
    try {
      for (const file of files) {
        const path = join(dataDir, file);
        if (!existsSync(path)) continue;
        const print = await fingerprint(path);
        if (seen.get(file) === print) continue;
        const copy = join(scratch, file);
        copyDatabase(path, copy);
        await blobs.put(keyOf(file), gzipSync(await readFile(copy)));
        seen.set(file, print);
        copied++;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
    return copied;
  };

  const run = (): Promise<number> => {
    running ??= once().finally(() => {
      running = undefined;
    });
    return running;
  };

  return {
    now: run,
    /** Every `minutes`, until stopped. A failed copy is logged and tried again next time. */
    every(minutes: number): () => void {
      const timer = setInterval(() => {
        run().catch((error: unknown) => {
          log('backup: could not copy the databases', error);
        });
      }, minutes * 60_000);
      timer.unref();
      return () => {
        clearInterval(timer);
      };
    },
  };
}
