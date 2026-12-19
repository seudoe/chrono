/**
 * Usernames (decision N150): the part of the email before the "@", with a number added on a
 * clash (a, a2, a3). Given once and never changed, so addresses like /user/a keep working.
 */
import type { Scope } from './storage/index.js';

const MAX = 39;
/** Words that are addresses on this server, so no one gets them as a name. */
export const RESERVED: readonly string[] = [
  'login',
  'docs',
  'extensions',
  'logout',
  'register',
  'code',
  'verify',
  'forgot',
  'reset',
  'social',
  'continue',
  'callback',
  'package',
  'admin',
  'api',
  'store',
  'dev',
  'user',
  'app',
  'docs',
  'download',
  'settings',
  'new',
  'site',
  'v1',
];

/** The name an address asks for, before any number: small letters, digits and dashes. */
export function baseUsername(email: string): string {
  const local = email.trim().toLowerCase().split('@')[0] ?? '';
  const clean = local.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const named = clean === '' ? 'user' : /^[a-z]/.test(clean) ? clean : `u${clean}`;
  return named.slice(0, MAX - 4).replace(/-+$/, '');
}

/** The first of a, a2, a3 … that is neither reserved nor taken. */
export async function pickUsername(
  email: string,
  taken: (name: string) => boolean | Promise<boolean>,
): Promise<string> {
  const base = baseUsername(email);
  const free = async (name: string): Promise<boolean> =>
    !RESERVED.includes(name) && !(await taken(name));
  if (await free(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base}${String(n)}`;
    if (await free(name)) return name;
  }
}

/** Usernames of one kind of account, kept next to its accounts. */
export async function usernameStore(scope: Scope): Promise<{
  forUser: (userId: string, email: string) => Promise<string>;
  userOf: (username: string) => Promise<string | undefined>;
}> {
  const table = scope.table('synqroy_username');
  await scope.db.exec(
    `CREATE TABLE IF NOT EXISTS ${table} (user_id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE)`,
  );
  return {
    forUser: (userId, email) =>
      scope.db.transaction(
        async (tx) => {
          const known = await tx.get(`SELECT username FROM ${table} WHERE user_id = ?`, [userId]);
          if (known !== undefined) return String(known.username);
          const name = await pickUsername(
            email,
            async (n) =>
              (await tx.get(`SELECT 1 AS x FROM ${table} WHERE username = ?`, [n])) !== undefined,
          );
          await tx.run(`INSERT INTO ${table} (user_id, username) VALUES (?, ?)`, [userId, name]);
          return name;
        },
        { lock: table },
      ),
    userOf: async (username) => {
      const r = await scope.db.get(`SELECT user_id FROM ${table} WHERE username = ?`, [username]);
      return r === undefined ? undefined : String(r.user_id);
    },
  };
}
