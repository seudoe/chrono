/**
 * Admin accounts: a list in the settings, signed in by an emailed code, for one hour. They have
 * no password and nobody can register as one; the list is the only way in.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { hashToken, secretToken, type Mailer } from './auth.js';
import type { Config } from './config.js';
import type { Storage } from './storage/index.js';
import { usernameStore } from './usernames.js';

export const ADMIN_SESSION_MS = 3_600_000;
const CODE_MS = 600_000;
const MAX_ATTEMPTS = 5;

export interface AdminSession {
  readonly adminId: string;
  readonly email: string;
  readonly username: string;
  readonly expiresAt: number;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export async function createAdmins(
  config: Config,
  mail: Mailer,
  storage: Storage,
  now: () => number,
) {
  const scope = storage.scope('admin');
  const db = scope.db;
  const [admin, code, session] = ['admin', 'admin_code', 'admin_session'].map((n) =>
    scope.table(n),
  ) as [string, string, string];
  await db.exec(`
    CREATE TABLE IF NOT EXISTS ${admin} (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${code} (
      email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${session} (
      hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  const names = await usernameStore(scope);
  const listed = (email: string): boolean => config.adminEmails.includes(email);
  const normal = (email: string): string => email.trim().toLowerCase();
  const codeHash = (email: string, secretCode: string): string =>
    createHmac('sha256', config.secret).update(`${email}\n${secretCode}`).digest('base64url');

  const adminFor = async (email: string): Promise<{ id: string; username: string }> => {
    const found = await db.get(`SELECT id FROM ${admin} WHERE email = ?`, [email]);
    const id = found === undefined ? secretToken().slice(0, 22) : String(found.id);
    if (found === undefined) {
      await db.run(`INSERT INTO ${admin} (id, email, created_at) VALUES (?,?,?)`, [
        id,
        email,
        now(),
      ]);
    }
    return { id, username: await names.forUser(id, email) };
  };

  return {
    /** Sends a code to a listed address; `false` for any other, which gets nothing. */
    async sendCode(address: string): Promise<boolean> {
      const email = normal(address);
      if (!listed(email)) return false;
      const secretCode = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await db.run(
        `INSERT INTO ${code} (email, hash, expires_at, attempts) VALUES (?,?,?,0)
         ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, expires_at = excluded.expires_at, attempts = 0`,
        [email, codeHash(email, secretCode), now() + CODE_MS],
      );
      await mail(email, secretCode, 'admin');
      return true;
    },

    /** A one-hour session for a right code; undefined for a wrong, used, expired or unlisted one. */
    async verify(
      address: string,
      given: string,
    ): Promise<{ token: string; session: AdminSession } | undefined> {
      const email = normal(address);
      const row = await db.get(`SELECT * FROM ${code} WHERE email = ?`, [email]);
      if (row === undefined || !listed(email)) return undefined;
      if (Number(row.expires_at) <= now() || Number(row.attempts) >= MAX_ATTEMPTS) {
        await db.run(`DELETE FROM ${code} WHERE email = ?`, [email]);
        return undefined;
      }
      const tried = Buffer.from(codeHash(email, given.trim()));
      const expected = Buffer.from(String(row.hash));
      if (tried.length !== expected.length || !timingSafeEqual(tried, expected)) {
        await db.run(`UPDATE ${code} SET attempts = attempts + 1 WHERE email = ?`, [email]);
        return undefined;
      }
      // One statement takes the code, so two requests with the same code cannot both win.
      if ((await db.run(`DELETE FROM ${code} WHERE email = ?`, [email])) === 0) return undefined;
      const who = await adminFor(email);
      const token = secretToken();
      const expiresAt = now() + ADMIN_SESSION_MS;
      await db.run(`INSERT INTO ${session} (hash, admin_id, expires_at) VALUES (?,?,?)`, [
        hashToken(token),
        who.id,
        expiresAt,
      ]);
      return { token, session: { adminId: who.id, email, username: who.username, expiresAt } };
    },

    /** Who a cookie belongs to, while its hour lasts and its address is still on the list. */
    async session(token: string): Promise<AdminSession | undefined> {
      const hash = hashToken(token);
      const row = await db.get(
        `SELECT s.expires_at, a.id, a.email FROM ${session} s JOIN ${admin} a ON a.id = s.admin_id
         WHERE s.hash = ?`,
        [hash],
      );
      if (row === undefined) return undefined;
      const email = String(row.email);
      if (Number(row.expires_at) <= now() || !listed(email)) {
        await db.run(`DELETE FROM ${session} WHERE hash = ?`, [hash]);
        return undefined;
      }
      return {
        adminId: String(row.id),
        email,
        username: await names.forUser(String(row.id), email),
        expiresAt: Number(row.expires_at),
      };
    },

    async end(token: string): Promise<void> {
      await db.run(`DELETE FROM ${session} WHERE hash = ?`, [hashToken(token)]);
    },

    /** Drops what has run out. */
    async prune(): Promise<void> {
      await db.run(`DELETE FROM ${session} WHERE expires_at <= ?`, [now()]);
      await db.run(`DELETE FROM ${code} WHERE expires_at <= ?`, [now()]);
    },
  };
}

export type Admins = Awaited<ReturnType<typeof createAdmins>>;
