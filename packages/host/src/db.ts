/**
 * The only place that touches the libSQL binding (ADR 0009). The data service owns the single
 * connection; main and the renderer never open the database.
 */
import Database from 'libsql';

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

export interface Db {
  exec(sql: string): void;
  all<T extends Row = Row>(sql: string, params?: readonly SqlValue[]): T[];
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller states the row shape
  get<T extends Row = Row>(sql: string, params?: readonly SqlValue[]): T | undefined;
  run(sql: string, params?: readonly SqlValue[]): { changes: number };
  /** Runs `fn` in `BEGIN IMMEDIATE … COMMIT`; rolls back if it throws. Not re-entrant. */
  immediate<T>(fn: () => T): T;
  /** A consistent snapshot of a live WAL database (never copy the -wal file). */
  snapshotTo(path: string): void;
  close(): void;
  readonly path: string;
}

interface Statement {
  all(...p: unknown[]): unknown[];
  get(...p: unknown[]): unknown;
  run(...p: unknown[]): { changes: number };
}
interface Handle {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

export function openDb(path: string, opts: { readonly?: boolean } = {}): Db {
  const raw = new Database(
    path,
    opts.readonly === true ? { readonly: true } : {},
  ) as unknown as Handle;
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA busy_timeout = 5000');
  raw.exec('PRAGMA synchronous = NORMAL');
  let depth = 0;
  const cache = new Map<string, Statement>();
  const stmt = (sql: string): Statement => {
    let s = cache.get(sql);
    if (s === undefined) {
      s = raw.prepare(sql);
      if (cache.size > 300) cache.clear();
      cache.set(sql, s);
    }
    return s;
  };
  return {
    path,
    exec: (sql) => {
      raw.exec(sql);
    },
    all: <T extends Row>(sql: string, params: readonly SqlValue[] = []) =>
      stmt(sql).all(...params) as T[],
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller states the row shape
    get: <T extends Row>(sql: string, params: readonly SqlValue[] = []) =>
      stmt(sql).get(...params) as T | undefined,
    run: (sql, params = []) => ({ changes: stmt(sql).run(...params).changes }),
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
    snapshotTo: (target) => {
      raw.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    },
    close: () => {
      cache.clear();
      raw.close();
    },
  };
}
