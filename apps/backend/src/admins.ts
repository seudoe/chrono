/**
 * Admin accounts: a list in the settings, signed in by an emailed code, for one hour. They have
 * no password and nobody can register as one; the list is the only way in.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashToken, secretToken, type Mailer } from './auth.js';
import type { Config } from './config.js';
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
export function createAdmins(config: Config, mail: Mailer, now: () => number) {
  const db = new DatabaseSync(join(config.dataDir, 'auth-admin.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_code (
      email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_session (
      hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  const names = usernameStore(db);
  const listed = (email: string): boolean => config.adminEmails.includes(email);
  const normal = (email: string): string => email.trim().toLowerCase();
  const codeHash = (email: string, code: string): string =>
    createHmac('sha256', config.secret).update(`${email}\n${code}`).digest('base64url');

  const adminFor = (email: string): { id: string; username: string } => {
    const found = db.prepare('SELECT id FROM admin WHERE email = ?').get(email) as
      { id: string } | undefined;
    const id = found?.id ?? secretToken().slice(0, 22);
    if (found === undefined) {
      db.prepare('INSERT INTO admin (id, email, created_at) VALUES (?,?,?)').run(id, email, now());
    }
    return { id, username: names.forUser(id, email) };
  };

  return {
    /** Sends a code to a listed address; to any other it does nothing, and the caller says the same. */
    async sendCode(address: string): Promise<void> {
      const email = normal(address);
      if (!listed(email)) return;
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      db.prepare(
        'INSERT OR REPLACE INTO admin_code (email, hash, expires_at, attempts) VALUES (?,?,?,0)',
      ).run(email, codeHash(email, code), now() + CODE_MS);
      await mail(email, code, 'admin');
    },

    /** A one-hour session for a right code; undefined for a wrong, used, expired or unlisted one. */
    verify(address: string, code: string): { token: string; session: AdminSession } | undefined {
      const email = normal(address);
      const row = db.prepare('SELECT * FROM admin_code WHERE email = ?').get(email) as
        { hash: string; expires_at: number; attempts: number } | undefined;
      if (row === undefined || !listed(email)) return undefined;
      if (row.expires_at <= now() || row.attempts >= MAX_ATTEMPTS) {
        db.prepare('DELETE FROM admin_code WHERE email = ?').run(email);
        return undefined;
      }
      const given = Buffer.from(codeHash(email, code.trim()));
      const expected = Buffer.from(row.hash);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        db.prepare('UPDATE admin_code SET attempts = attempts + 1 WHERE email = ?').run(email);
        return undefined;
      }
      db.prepare('DELETE FROM admin_code WHERE email = ?').run(email);
      const admin = adminFor(email);
      const token = secretToken();
      const expiresAt = now() + ADMIN_SESSION_MS;
      db.prepare('INSERT INTO admin_session (hash, admin_id, expires_at) VALUES (?,?,?)').run(
        hashToken(token),
        admin.id,
        expiresAt,
      );
      return { token, session: { adminId: admin.id, email, username: admin.username, expiresAt } };
    },

    /** Who a cookie belongs to, while its hour lasts and its address is still on the list. */
    session(token: string): AdminSession | undefined {
      const hash = hashToken(token);
      const row = db
        .prepare(
          `SELECT s.expires_at, a.id, a.email FROM admin_session s JOIN admin a ON a.id = s.admin_id
           WHERE s.hash = ?`,
        )
        .get(hash) as { expires_at: number; id: string; email: string } | undefined;
      if (row === undefined) return undefined;
      if (row.expires_at <= now() || !listed(row.email)) {
        db.prepare('DELETE FROM admin_session WHERE hash = ?').run(hash);
        return undefined;
      }
      return {
        adminId: row.id,
        email: row.email,
        username: names.forUser(row.id, row.email),
        expiresAt: row.expires_at,
      };
    },

    end(token: string): void {
      db.prepare('DELETE FROM admin_session WHERE hash = ?').run(hashToken(token));
    },

    /** Drops what has run out. */
    prune(): void {
      db.prepare('DELETE FROM admin_session WHERE expires_at <= ?').run(now());
      db.prepare('DELETE FROM admin_code WHERE expires_at <= ?').run(now());
    },

    close(): void {
      db.close();
    },
  };
}

export type Admins = ReturnType<typeof createAdmins>;
