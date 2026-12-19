/** File storage on disk and in Supabase (against a stand-in that answers like its HTTP interface), and the SQLite backup. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { fakeSupabase } from '../../test/supabase.js';
import { backups, restoreMissing } from './backup.js';
import { diskBlobs, supabaseBlobs } from './blobs.js';
import { openSqlite } from './sqlite.js';
import type { Blobs } from './types.js';

const dirs: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'synqroy-blobs-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // Still open on Windows.
    }
  }
});

const contract = (name: string, make: () => Promise<Blobs>): void => {
  describe(`${name} file storage`, () => {
    it('keeps, replaces, reads and removes a file', async () => {
      const blobs = await make();
      expect(await blobs.get('packages/a.chx')).toBeUndefined();
      await blobs.put('packages/a.chx', Buffer.from('one'));
      expect((await blobs.get('packages/a.chx'))?.toString()).toBe('one');
      await blobs.put('packages/a.chx', Buffer.from('two'));
      expect((await blobs.get('packages/a.chx'))?.toString()).toBe('two');
      await blobs.delete('packages/a.chx');
      expect(await blobs.get('packages/a.chx')).toBeUndefined();
      await blobs.delete('packages/a.chx');
    });

    it('refuses a key that could reach outside its folder', async () => {
      const blobs = await make();
      for (const key of ['../x', 'a/../../x', '/etc/passwd', 'a b', 'a//b', '']) {
        await expect(blobs.put(key, Buffer.from('x'))).rejects.toThrow('Not a storage key');
      }
    });
  });
};

contract('disk', () => Promise.resolve(diskBlobs(temp())));
contract('Supabase', () =>
  supabaseBlobs({
    url: 'https://example.supabase.co/',
    serviceRoleKey: 'service-key',
    bucket: 'synqroy',
    fetch: fakeSupabase().fetch,
  }),
);

describe('Supabase file storage', () => {
  const settings = (f: typeof fetch) => ({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    bucket: 'synqroy',
    fetch: f,
  });

  it('makes its bucket once, treats "already there" as fine, and sends the service key', async () => {
    const fake = fakeSupabase({ bucketExists: true });
    const blobs = await supabaseBlobs(settings(fake.fetch));
    await blobs.put('files/x/y', Buffer.from('data'));
    expect(fake.seen[0]).toMatchObject({ method: 'POST', path: '/storage/v1/bucket' });
    const upload = fake.seen.find((r) => r.path.endsWith('/files/x/y'));
    expect(upload?.headers.get('authorization')).toBe('Bearer service-key');
    expect(upload?.headers.get('apikey')).toBe('service-key');
    expect(upload?.headers.get('x-upsert')).toBe('true');
  });

  it('tries again after a server error, then gives up with a clear error', async () => {
    const flaky = fakeSupabase({ failFirst: 2 });
    const blobs = await supabaseBlobs(settings(flaky.fetch));
    await blobs.put('a', Buffer.from('ok'));
    expect(flaky.objects.get('a')?.toString()).toBe('ok');

    const down = fakeSupabase({ failFirst: 99 });
    const gone = await supabaseBlobs(settings(down.fetch));
    await expect(gone.get('a')).rejects.toThrow('503');
  }, 20_000);

  it('refuses to start when the bucket cannot be made', async () => {
    const refuse: typeof fetch = () => Promise.resolve(new Response('no', { status: 403 }));
    await expect(supabaseBlobs(settings(refuse))).rejects.toThrow('refused the bucket');
  });
});

describe('the SQLite backup', () => {
  it('copies what changed, skips what did not, and puts a lost file back', async () => {
    const data = temp();
    const store = temp();
    const blobs = diskBlobs(store);
    const db = openSqlite(join(data, 'one.db'));
    await db.exec('CREATE TABLE t (n INTEGER)');
    await db.run('INSERT INTO t VALUES (?)', [41]);

    const copies = backups(data, blobs, ['one.db', 'missing.db']);
    expect(await copies.now()).toBe(1);
    expect(await copies.now()).toBe(0);
    await db.run('INSERT INTO t VALUES (?)', [42]);
    expect(await copies.now()).toBe(1);
    await db.close();

    // A new, empty disk (the old one was wiped): the copy brings the data back.
    const fresh = temp();
    expect(await restoreMissing(fresh, blobs, ['one.db', 'missing.db'])).toEqual(['one.db']);
    const back = openSqlite(join(fresh, 'one.db'));
    expect((await back.all('SELECT n FROM t ORDER BY n')).map((r) => r.n)).toEqual([41, 42]);
    await back.close();

    // A file that is already there is never overwritten.
    expect(await restoreMissing(fresh, blobs, ['one.db'])).toEqual([]);
    const raw = await blobs.get('backups/one.db.gz');
    expect(
      gunzipSync(raw ?? Buffer.alloc(0))
        .subarray(0, 15)
        .toString(),
    ).toBe('SQLite format 3');
  });

  it('makes two overlapping requests share one copy', async () => {
    const data = temp();
    const db = openSqlite(join(data, 'two.db'));
    await db.exec('CREATE TABLE t (n INTEGER)');
    const copies = backups(data, diskBlobs(temp()), ['two.db']);
    const [a, b] = await Promise.all([copies.now(), copies.now()]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    await db.close();
  });
});
