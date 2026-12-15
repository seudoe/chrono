/**
 * The browser's database: SQLite compiled to WebAssembly, kept in this site's private storage.
 * The build puts this in place of `@kalends/host/db`, so the data rules above it are unchanged.
 * It runs only in the data worker.
 */
import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import type { Db, Row, SqlValue } from '@kalends/host/db';

export type { Db, Row, SqlValue };

type Open = (path: string) => Database;
let open: Open | undefined;

/** Must finish before the first `openDb`. */
export async function prepare(options: { memory?: boolean } = {}): Promise<void> {
  const sqlite3 = await sqlite3InitModule();
  if (options.memory === true) {
    open = () => new sqlite3.oo1.DB(':memory:');
    return;
  }
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'kalends' });
  open = (path) => new pool.OpfsSAHPoolDb(path);
}

export function openDb(path: string): Db {
  if (open === undefined) throw new Error('The database engine is not ready.');
  const raw = open(path);
  raw.exec('PRAGMA foreign_keys = ON');
  let depth = 0;
  const all = <T extends Row>(sql: string, params: readonly SqlValue[] = []): T[] =>
    raw.exec({
      sql,
      // Binding an empty list to a statement without parameters is an error here.
      ...(params.length === 0 ? {} : { bind: [...params] }),
      rowMode: 'object',
      returnValue: 'resultRows',
    }) as unknown as T[];
  return {
    path,
    exec: (sql) => {
      raw.exec(sql);
    },
    all,
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller states the row shape
    get: <T extends Row>(sql: string, params?: readonly SqlValue[]) => all<T>(sql, params)[0],
    run: (sql, params = []) => {
      all(sql, params);
      return { changes: raw.changes() };
    },
    immediate: (fn) => {
      if (depth > 0) throw new Error('Nested transactions are not supported');
      raw.exec('BEGIN IMMEDIATE');
      depth = 1;
      try {
        const out = fn();
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        depth = 0;
      }
    },
    // The browser has no backup folder; the synced account and exports are the copies.
    snapshotTo: () => undefined,
    close: () => {
      raw.close();
    },
  };
}
