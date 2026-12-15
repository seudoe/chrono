/**
 * The one place that decides where data lives. `KALENDS_DB` picks the database (a SQLite file, or
 * Postgres: Supabase, Neon …) and `KALENDS_FILES` picks the file storage (this disk, or Supabase
 * Storage). To add another database or store, add a driver here; nothing else changes.
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { log } from '../log.js';
import { backups, restoreMissing } from './backup.js';
import { diskBlobs, supabaseBlobs } from './blobs.js';
import { authPool, openPostgres } from './postgres.js';
import { SCHEMA } from './schema.js';
import { openSqlite, type SqliteDatabase } from './sqlite.js';
import type { Blobs, Scope, ScopeName, Storage, StorageSettings } from './types.js';

export type {
  Blobs,
  Db,
  Dialect,
  Row,
  Scope,
  ScopeName,
  SqlValue,
  Storage,
  StorageSettings,
} from './types.js';

const MAIN_FILE = 'kalends-server.db';
const SCOPE_FILE: Record<ScopeName, string> = {
  user: 'auth-user.db',
  dev: 'auth-dev.db',
  admin: 'auth-admin.db',
};
const SQLITE_FILES = [MAIN_FILE, ...Object.values(SCOPE_FILE)];

async function filesFor(settings: StorageSettings): Promise<Blobs> {
  if (settings.KALENDS_FILES === 'disk') return diskBlobs(settings.dataDir);
  if (settings.SUPABASE_URL === undefined || settings.SUPABASE_SERVICE_ROLE_KEY === undefined) {
    throw new Error('KALENDS_FILES=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  return supabaseBlobs({
    url: settings.SUPABASE_URL,
    serviceRoleKey: settings.SUPABASE_SERVICE_ROLE_KEY,
    bucket: settings.KALENDS_STORAGE_BUCKET,
  });
}

export async function openStorage(settings: StorageSettings): Promise<Storage> {
  const blobs = await filesFor(settings);
  const dataDir = settings.dataDir;

  if (settings.KALENDS_DB === 'postgres') {
    const url = settings.KALENDS_DATABASE_URL;
    if (url === undefined) throw new Error('KALENDS_DB=postgres needs KALENDS_DATABASE_URL.');
    const database = openPostgres(url);
    await database.exec(SCHEMA);
    const scopes = new Map<ScopeName, Scope>();
    let pool: ReturnType<typeof authPool> | undefined;
    return {
      dialect: 'postgres',
      main: database,
      blobs,
      scope(name) {
        let scope = scopes.get(name);
        if (scope === undefined) {
          const prefix = `${name[0] ?? ''}_`;
          scope = {
            db: database,
            prefix,
            table: (table) => `${prefix}${table}`,
            get auth() {
              pool ??= authPool(url);
              return pool;
            },
          };
          scopes.set(name, scope);
        }
        return scope;
      },
      backupNow: () => Promise.resolve(0),
      async close() {
        await pool?.end();
        await database.close();
      },
    };
  }

  // SQLite: one file for the server and one for each kind of account.
  const copies = settings.backupMinutes > 0 ? backups(dataDir, blobs, SQLITE_FILES) : undefined;
  if (copies !== undefined) {
    const back = await restoreMissing(dataDir, blobs, SQLITE_FILES);
    if (back.length > 0) log(`Restored from the last backup: ${back.join(', ')}.`);
  }
  const main = openSqlite(join(dataDir, MAIN_FILE));
  await main.exec(SCHEMA);
  const opened: SqliteDatabase[] = [];
  const handles: DatabaseSync[] = [];
  const scopes = new Map<ScopeName, Scope>();
  const stop = copies?.every(settings.backupMinutes);
  return {
    dialect: 'sqlite',
    main,
    blobs,
    scope(name) {
      let scope = scopes.get(name);
      if (scope === undefined) {
        const path = join(dataDir, SCOPE_FILE[name]);
        const db = openSqlite(path);
        opened.push(db);
        let handle: DatabaseSync | undefined;
        scope = {
          db,
          prefix: '',
          table: (table) => table,
          get auth() {
            if (handle === undefined) {
              handle = new DatabaseSync(path, { timeout: 5000 });
              handles.push(handle);
            }
            return handle;
          },
        };
        scopes.set(name, scope);
      }
      return scope;
    },
    backupNow: () => copies?.now() ?? Promise.resolve(0),
    async close() {
      stop?.();
      for (const handle of handles) handle.close();
      for (const db of opened) await db.close();
      await main.close();
    },
  };
}
