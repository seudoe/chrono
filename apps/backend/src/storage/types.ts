import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';

/**
 * What the rest of the server may know about its storage (decision N157). Nothing outside
 * `storage/` imports a database or a file-storage library: change a driver there, and no store,
 * route or page changes. Statements are written once, with `?` placeholders and the portable
 * subset of SQL that SQLite and Postgres share; the few differences live behind `Db`.
 */
export type SqlValue = string | number | null;
export type Row = Record<string, unknown>;
export type Dialect = 'sqlite' | 'postgres';

export interface TransactionOptions {
  /**
   * Transactions with the same key never run at the same time. SQLite has one writer anyway, so
   * it ignores this; Postgres uses it where a read must not be overtaken by another write.
   */
  readonly lock?: string;
}

export interface Db {
  readonly dialect: Dialect;
  all<T extends Row = Row>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  get<T extends Row = Row>(sql: string, params?: readonly SqlValue[]): Promise<T | undefined>;
  /** The number of rows changed. */
  run(sql: string, params?: readonly SqlValue[]): Promise<number>;
  /** Creates tables and indexes: SQL written for SQLite, made to fit the dialect. */
  exec(script: string): Promise<void>;
  /**
   * `BEGIN … COMMIT`, rolled back if `fn` throws. Inside `fn`, use only the `tx` it is given: a
   * statement on the outer `Db` is not part of the transaction (and in SQLite waits for it).
   * Called inside another transaction it simply joins that one.
   */
  transaction<T>(fn: (tx: Db) => Promise<T>, options?: TransactionOptions): Promise<T>;
  /** An SQL expression for the text of one field of a JSON document kept in a column. */
  jsonText(column: string, key: string): string;
}

/** Where bigger things live: extension packages, the signing key, backups. */
export interface Blobs {
  readonly kind: 'disk' | 'supabase';
  put(key: string, data: Uint8Array): Promise<void>;
  /** Undefined when there is nothing under that key. */
  get(key: string): Promise<Buffer | undefined>;
  delete(key: string): Promise<void>;
}

/** What Better Auth is given as its database: a SQLite handle or a Postgres pool. */
export type AuthDatabase = DatabaseSync | Pool;

/** The account tables of one kind of person, kept apart from the server's own. */
export interface Scope {
  readonly db: Db;
  /** A table of ours in this scope (Postgres keeps every scope in one database, so it prefixes). */
  table(name: string): string;
  /** Prefix for the library's own tables, for the same reason. */
  readonly prefix: string;
  readonly auth: AuthDatabase;
}

export type ScopeName = 'user' | 'dev' | 'admin';

export interface Storage {
  readonly dialect: Dialect;
  /** Calendars, devices, sessions and the store: everything that is not an account. */
  readonly main: Db;
  scope(name: ScopeName): Scope;
  readonly blobs: Blobs;
  /** Copies the SQLite files to `blobs` now; resolves to how many files changed. */
  backupNow(): Promise<number>;
  close(): Promise<void>;
}

/** The settings storage reads (a slice of the server's `Config`). */
export interface StorageSettings {
  readonly dataDir: string;
  readonly SYNQROY_DB: Dialect;
  readonly SYNQROY_DATABASE_URL: string | undefined;
  readonly SYNQROY_FILES: 'disk' | 'supabase';
  readonly SUPABASE_URL: string | undefined;
  readonly SUPABASE_SERVICE_ROLE_KEY: string | undefined;
  readonly SYNQROY_STORAGE_BUCKET: string;
  /** 0 when off. */
  readonly backupMinutes: number;
}
