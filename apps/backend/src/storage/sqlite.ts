/** The SQLite driver (libSQL; a local file). */
import Database from 'libsql';
import type { Db, Row, SqlValue, TransactionOptions } from './types.js';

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

/** Runs one thing at a time, in the order asked. */
function serial(): <T>(fn: () => Promise<T> | T) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T> | T): Promise<T> => {
    const done = tail.then(fn);
    tail = done.catch(() => undefined);
    return done;
  };
}

const JSON_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The library adds a timing note to each row; the rest of the server only wants the columns. */
function clean(row: unknown): Row {
  if (typeof row === 'object' && row !== null && '_metadata' in row) {
    const { _metadata: _timing, ...columns } = row as Record<string, unknown>;
    return columns;
  }
  return row as Row;
}

export interface SqliteDatabase extends Db {
  close(): Promise<void>;
}

class Sqlite implements SqliteDatabase {
  readonly dialect = 'sqlite' as const;

  constructor(
    private readonly raw: Handle,
    private readonly one: ReturnType<typeof serial>,
    private readonly cache: Map<string, Statement>,
    /** True for the handle a transaction hands out: it already holds the turn. */
    private readonly held: boolean,
  ) {}

  private stmt(sql: string): Statement {
    let s = this.cache.get(sql);
    if (s === undefined) {
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  private turn<T>(fn: () => T): Promise<T> {
    if (!this.held) return this.one(fn);
    try {
      return Promise.resolve(fn());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  all<T extends Row = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.turn(() =>
      this.stmt(sql)
        .all(...params)
        .map((r) => clean(r) as T),
    );
  }

  get<T extends Row = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T | undefined> {
    return this.turn(() => {
      const row = this.stmt(sql).get(...params);
      return row === undefined ? undefined : (clean(row) as T);
    });
  }

  run(sql: string, params: readonly SqlValue[] = []): Promise<number> {
    return this.turn(() => this.stmt(sql).run(...params).changes);
  }

  exec(script: string): Promise<void> {
    return this.turn(() => {
      this.raw.exec(script);
    });
  }

  transaction<T>(fn: (tx: Db) => Promise<T>, _options?: TransactionOptions): Promise<T> {
    if (this.held) return fn(this);
    return this.one(async () => {
      this.raw.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(new Sqlite(this.raw, this.one, this.cache, true));
        this.raw.exec('COMMIT');
        return out;
      } catch (error) {
        this.raw.exec('ROLLBACK');
        throw error;
      }
    });
  }

  jsonText(column: string, key: string): string {
    if (!JSON_KEY.test(key)) throw new Error(`Not a JSON key: ${key}`);
    return `json_extract(${column}, '$.${key}')`;
  }

  close(): Promise<void> {
    return this.one(() => {
      this.cache.clear();
      this.raw.close();
    });
  }
}

export function openSqlite(path: string): SqliteDatabase {
  const raw = new Database(path) as unknown as Handle;
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA busy_timeout = 5000');
  raw.exec('PRAGMA synchronous = NORMAL');
  return new Sqlite(raw, serial(), new Map(), false);
}

/** A consistent copy of a database file, taken while it is in use. */
export function copyDatabase(from: string, to: string): void {
  const raw = new Database(from, { readonly: true }) as unknown as Handle;
  try {
    raw.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
  } finally {
    raw.close();
  }
}
