/**
 * Usernames (decision N150): the part of the email before the "@", with a number added on a
 * clash (a, a2, a3). Given once and never changed, so addresses like /user/a keep working.
 */
import type { DatabaseSync } from 'node:sqlite';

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
export function pickUsername(email: string, taken: (name: string) => boolean): string {
  const base = baseUsername(email);
  const free = (name: string): boolean => !RESERVED.includes(name) && !taken(name);
  if (free(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base}${String(n)}`;
    if (free(name)) return name;
  }
}

/** Usernames of one kind of account, kept next to its accounts. */
export function usernameStore(db: DatabaseSync): {
  forUser: (userId: string, email: string) => string;
  userOf: (username: string) => string | undefined;
} {
  db.exec(
    'CREATE TABLE IF NOT EXISTS kalends_username (user_id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE)',
  );
  const byUser = db.prepare('SELECT username FROM kalends_username WHERE user_id = ?');
  const byName = db.prepare('SELECT user_id FROM kalends_username WHERE username = ?');
  const insert = db.prepare('INSERT INTO kalends_username (user_id, username) VALUES (?, ?)');
  return {
    forUser(userId, email) {
      const known = byUser.get(userId) as { username: string } | undefined;
      if (known !== undefined) return known.username;
      const name = pickUsername(email, (n) => byName.get(n) !== undefined);
      insert.run(userId, name);
      return name;
    },
    userOf: (username) => (byName.get(username) as { user_id: string } | undefined)?.user_id,
  };
}
