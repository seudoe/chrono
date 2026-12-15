/** The Postgres driver (`pg`): Supabase, Neon, or any server that speaks Postgres. */
import pg from 'pg';
import { log } from '../log.js';
import type { Db, Row, SqlValue, TransactionOptions } from './types.js';

const JSON_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `?` placeholders become `$1, $2 …`; a `?` inside a quoted string is left alone. */
export function numbered(sql: string): string {
  let n = 0;
  let quoted = false;
  let out = '';
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${String(++n)}` : ch;
  }
  return out;
}

/** SQLite's table syntax, in Postgres's words. Whole-number columns hold milliseconds: 64 bits. */
export function toPostgres(script: string): string {
  return script
    .replace(/\bINTEGER PRIMARY KEY AUTOINCREMENT\b/g, 'BIGSERIAL PRIMARY KEY')
    .replace(/\bINTEGER\b/g, 'BIGINT');
}

/** Whole numbers and sums come back as numbers, not as strings. */
const numbers = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary'): unknown =>
    oid === 20 || oid === 1700
      ? (text: string): number => Number(text)
      : // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment -- pg hands over plain numbers
        pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser,
};

/** Settings for a pool: an encrypted link, unless the server is this computer. */
export function poolSettings(url: string): pg.PoolConfig {
  const parsed = new URL(url);
  const local = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname);
  const mode = parsed.searchParams.get('sslmode');
  parsed.searchParams.delete('sslmode');
  return {
    connectionString: parsed.toString(),
    ...(local || mode === 'disable' ? {} : { ssl: { rejectUnauthorized: false } }),
  };
}

type Queryable = Pick<pg.Pool, 'query'>;

export interface PostgresDatabase extends Db {
  close(): Promise<void>;
}

class Postgres implements PostgresDatabase {
  readonly dialect = 'postgres' as const;

  constructor(
    private readonly q: Queryable,
    private readonly pool: pg.Pool,
    private readonly inTransaction: boolean,
  ) {}

  async all<T extends Row = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return (await this.q.query(numbered(sql), [...params])).rows as T[];
  }

  async get<T extends Row = Row>(
    sql: string,
    params: readonly SqlValue[] = [],
  ): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<number> {
    return (await this.q.query(numbered(sql), [...params])).rowCount ?? 0;
  }

  async exec(script: string): Promise<void> {
    await this.q.query(toPostgres(script));
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>, options?: TransactionOptions): Promise<T> {
    if (this.inTransaction) return fn(this);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (options?.lock !== undefined) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [options.lock]);
      }
      const out = await fn(new Postgres(client, this.pool, true));
      await client.query('COMMIT');
      return out;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  jsonText(column: string, key: string): string {
    if (!JSON_KEY.test(key)) throw new Error(`Not a JSON key: ${key}`);
    return `(${column}::json ->> '${key}')`;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function openPostgres(url: string, max = 10): PostgresDatabase {
  const pool = new pg.Pool({ ...poolSettings(url), max, types: numbers });
  pool.on('error', (error) => {
    log('postgres: an idle connection failed', error.message);
  });
  return new Postgres(pool, pool, false);
}

/** A pool for the sign-in library, which brings its own way of reading values. */
export function authPool(url: string): pg.Pool {
  const pool = new pg.Pool({ ...poolSettings(url), max: 5 });
  pool.on('error', (error) => {
    log('postgres: an idle connection failed', error.message);
  });
  return pool;
}
