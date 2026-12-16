/**
 * What every database driver must do the same way. The SQLite driver runs on a file; the Postgres
 * driver runs against a real Postgres engine (PGlite) behind a socket, so the wire protocol, the
 * `$1` numbering, 64-bit numbers and transactions are the real thing.
 */
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { numbered, openPostgres, poolSettings, toPostgres } from './postgres.js';
import { SCHEMA } from './schema.js';
import { openSqlite } from './sqlite.js';
import type { Db } from './types.js';

type Closable = Db & { close(): Promise<void> };

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });

const dir = mkdtempSync(join(tmpdir(), 'kalends-db-'));
let engine: PGlite;
let socket: PGLiteSocketServer;
let port = 0;

beforeAll(async () => {
  port = await freePort();
  engine = await PGlite.create();
  socket = new PGLiteSocketServer({ db: engine, port, host: '127.0.0.1' });
  await socket.start();
}, 120_000);

afterAll(async () => {
  await socket.stop();
  await engine.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Still open on Windows.
  }
});

const drivers: [string, () => Promise<Closable>][] = [
  ['sqlite', () => Promise.resolve(openSqlite(join(dir, `t-${String(Math.random())}.db`)))],
  // PGlite serves one connection at a time, so the pool holds one.
  [
    'postgres',
    () =>
      Promise.resolve(
        openPostgres(`postgres://postgres:postgres@127.0.0.1:${String(port)}/postgres`, 1),
      ),
  ],
];

describe.each(drivers)('the %s driver', (name, open) => {
  let db: Closable;
  const table = `t_${name}`;
  beforeAll(async () => {
    db = await open();
    await db.exec(
      `CREATE TABLE IF NOT EXISTS ${table} (k TEXT PRIMARY KEY, n INTEGER NOT NULL, data TEXT);
       CREATE TABLE IF NOT EXISTS ${table}_log (id INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT NOT NULL)`,
    );
  }, 120_000);
  afterAll(async () => {
    await db.close();
  });

  it('writes and reads rows with ? placeholders, and leaves a ? inside a string alone', async () => {
    expect(await db.run(`INSERT INTO ${table} (k, n) VALUES (?, ?)`, ['a', 1])).toBe(1);
    await db.run(`INSERT INTO ${table} (k, n, data) VALUES (?, ?, '?')`, ['b', 2]);
    expect(await db.get(`SELECT * FROM ${table} WHERE k = ?`, ['a'])).toMatchObject({ n: 1 });
    expect((await db.get(`SELECT data FROM ${table} WHERE k = 'b'`))?.data).toBe('?');
    expect(await db.get(`SELECT * FROM ${table} WHERE k = ?`, ['nobody'])).toBeUndefined();
    expect(await db.all(`SELECT k FROM ${table} WHERE n > ? ORDER BY k`, [0])).toEqual([
      { k: 'a' },
      { k: 'b' },
    ]);
  });

  it('upserts and returns the new value', async () => {
    const sql = `INSERT INTO ${table} (k, n) VALUES (?, 1)
      ON CONFLICT(k) DO UPDATE SET n = ${table}.n + 1 RETURNING n`;
    expect((await db.get(sql, ['up']))?.n).toBe(1);
    expect((await db.get(sql, ['up']))?.n).toBe(2);
    await db.run(`INSERT INTO ${table} (k, n) VALUES (?, 5) ON CONFLICT DO NOTHING`, ['up']);
    expect((await db.get(`SELECT n FROM ${table} WHERE k = ?`, ['up']))?.n).toBe(2);
  });

  it('gives counts, sums and millisecond times back as numbers', async () => {
    const ms = Date.parse('2026-06-01T12:00:00Z');
    await db.run(`INSERT INTO ${table} (k, n) VALUES (?, ?)`, ['time', ms]);
    const row = await db.get(
      `SELECT COUNT(*) AS c, SUM(n) AS s, MAX(n) AS m FROM ${table} WHERE k = ?`,
      ['time'],
    );
    expect(row).toEqual({ c: 1, s: ms, m: ms });
    expect(typeof row?.c).toBe('number');
  });

  it('reads a key of a JSON column the same way', async () => {
    await db.run(`INSERT INTO ${table} (k, n, data) VALUES (?, 0, ?)`, [
      'json',
      JSON.stringify({ title: 'Lunch', deep: { x: 1 } }),
    ]);
    const row = await db.get(
      `SELECT ${db.jsonText('data', 'title')} AS v FROM ${table} WHERE k = ?`,
      ['json'],
    );
    expect(row?.v).toBe('Lunch');
    expect(() => db.jsonText('data', "x'; DROP TABLE y; --")).toThrow('Not a JSON key');
  });

  it('keeps everything or nothing in a transaction, and a nested one joins it', async () => {
    await db.transaction(async (tx) => {
      await tx.run(`INSERT INTO ${table}_log (note) VALUES ('kept')`);
      await tx.transaction(async (inner) => {
        await inner.run(`INSERT INTO ${table}_log (note) VALUES ('also kept')`);
      });
    });
    await expect(
      db.transaction(async (tx) => {
        await tx.run(`INSERT INTO ${table}_log (note) VALUES ('lost')`);
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    const notes = (await db.all(`SELECT note FROM ${table}_log ORDER BY id`)).map((r) => r.note);
    expect(notes).toEqual(['kept', 'also kept']);
  });

  it('does not lose an update when many transactions read, then write, under one lock', async () => {
    await db.run(`INSERT INTO ${table} (k, n) VALUES ('counter', 0)`);
    await Promise.all(
      Array.from({ length: 25 }, () =>
        db.transaction(
          async (tx) => {
            const row = await tx.get(`SELECT n FROM ${table} WHERE k = 'counter'`);
            await tx.run(`UPDATE ${table} SET n = ? WHERE k = 'counter'`, [Number(row?.n) + 1]);
          },
          { lock: 'counter' },
        ),
      ),
    );
    expect((await db.get(`SELECT n FROM ${table} WHERE k = 'counter'`))?.n).toBe(25);
  });

  it('runs the shared table definitions, twice, and numbers new rows by itself', async () => {
    await db.exec(SCHEMA);
    await db.exec(SCHEMA);
    expect(await db.all('SELECT * FROM audit_log')).toEqual([]);
    await db.run('INSERT INTO audit_log (at, actor, action) VALUES (?, ?, ?)', [1, 'a', 'b']);
    await db.run('INSERT INTO audit_log (at, actor, action) VALUES (?, ?, ?)', [2, 'a', 'c']);
    expect((await db.all('SELECT id FROM audit_log ORDER BY id')).map((r) => r.id)).toEqual([1, 2]);
  });

  it('reports a failed statement as an error', async () => {
    await expect(db.get('SELECT * FROM no_such_table')).rejects.toThrow();
  });
});

describe('SQL translation', () => {
  it('numbers the placeholders, skipping those inside quotes', () => {
    expect(numbered('SELECT ? , ? WHERE a = ?')).toBe('SELECT $1 , $2 WHERE a = $3');
    expect(numbered("SELECT '?', ? WHERE b = 'x?y' AND c = ?")).toBe(
      "SELECT '?', $1 WHERE b = 'x?y' AND c = $2",
    );
  });

  it('widens whole-number columns and turns auto-numbering into a sequence', () => {
    expect(
      toPostgres('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, n INTEGER NOT NULL)'),
    ).toBe('CREATE TABLE t (id BIGSERIAL PRIMARY KEY, n BIGINT NOT NULL)');
  });

  it('encrypts the link to a remote database, but not to this computer', () => {
    expect(poolSettings('postgres://u:p@db.example.com:5432/postgres?sslmode=require')).toEqual({
      connectionString: 'postgres://u:p@db.example.com:5432/postgres',
      ssl: { rejectUnauthorized: false },
    });
    expect(poolSettings('postgres://u:p@127.0.0.1:5432/postgres')).toEqual({
      connectionString: 'postgres://u:p@127.0.0.1:5432/postgres',
    });
    expect(poolSettings('postgres://u:p@db.example.com/x?sslmode=disable')).not.toHaveProperty(
      'ssl',
    );
  });
});
