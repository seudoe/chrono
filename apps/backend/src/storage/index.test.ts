/** The pieces wired together: SQLite on a wiped disk with its backup in Supabase Storage. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../../test/supabase.js';
import { loadConfig } from '../config.js';
import { openStorage } from './index.js';

const dirs: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'synqroy-storage-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(() => {
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // Still open on Windows.
    }
  }
});

const supabaseEnv = {
  SYNQROY_FILES: 'supabase',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SYNQROY_STORAGE_BUCKET: 'synqroy',
};

describe('SQLite with its files and backup in Supabase Storage', () => {
  it('is on by default only when files are in Supabase, and can be set', () => {
    expect(loadConfig({ SYNQROY_DATA_DIR: temp() }).backupMinutes).toBe(0);
    expect(loadConfig({ SYNQROY_DATA_DIR: temp(), ...supabaseEnv }).backupMinutes).toBe(10);
    expect(
      loadConfig({ SYNQROY_DATA_DIR: temp(), ...supabaseEnv, SYNQROY_BACKUP_MINUTES: '0' })
        .backupMinutes,
    ).toBe(0);
  });

  it('brings accounts and calendars back on a new, empty disk', async () => {
    const bucket = fakeSupabase();
    vi.stubGlobal('fetch', bucket.fetch);

    const first = await openStorage(loadConfig({ SYNQROY_DATA_DIR: temp(), ...supabaseEnv }));
    await first.main.run('INSERT INTO audit_log (at, actor, action) VALUES (?, ?, ?)', [
      1,
      'me',
      'before the wipe',
    ]);
    await first.scope('user').db.exec('CREATE TABLE IF NOT EXISTS note (v TEXT)');
    await first.scope('user').db.run('INSERT INTO note VALUES (?)', ['kept']);
    await first.blobs.put('market-key.pem', Buffer.from('a key'));
    await first.backupNow();
    await first.close();
    expect([...bucket.objects.keys()].sort()).toEqual([
      'backups/auth-user.db.gz',
      'backups/synqroy-server.db.gz',
      'market-key.pem',
    ]);

    // The host wiped the disk: a new folder, the same bucket.
    const second = await openStorage(loadConfig({ SYNQROY_DATA_DIR: temp(), ...supabaseEnv }));
    expect((await second.main.all('SELECT actor, action FROM audit_log')).length).toBe(1);
    expect((await second.scope('user').db.all('SELECT v FROM note')).map((r) => r.v)).toEqual([
      'kept',
    ]);
    expect((await second.blobs.get('market-key.pem'))?.toString()).toBe('a key');
    await second.close();
  });

  it('keeps nothing extra when files stay on disk', async () => {
    const storage = await openStorage(loadConfig({ SYNQROY_DATA_DIR: temp() }));
    expect(storage.blobs.kind).toBe('disk');
    expect(storage.dialect).toBe('sqlite');
    expect(await storage.backupNow()).toBe(0);
    await storage.close();
  });
});
