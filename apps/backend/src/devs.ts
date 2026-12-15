/** Developers' browser sessions and bans. The accounts themselves are in `auth-dev.db`. */
import { hashToken, secretToken } from './auth.js';
import type { Db } from './data/db.js';

export const DEV_SESSION_MS = 7 * 24 * 3_600_000;

export interface Ban {
  readonly reason: string;
  readonly at: number;
  readonly by: string;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function devsStore(db: Db, now: () => number) {
  const banOf = (devId: string): Ban | undefined => {
    const r = db.get('SELECT reason, at, by FROM dev_bans WHERE dev_id = ?', [devId]);
    return r === undefined
      ? undefined
      : { reason: String(r.reason), at: Number(r.at), by: String(r.by) };
  };
  return {
    startSession(devId: string): string {
      const token = secretToken();
      db.run('DELETE FROM dev_sessions WHERE expires_at <= ?', [now()]);
      db.run('INSERT INTO dev_sessions VALUES (?,?,?)', [
        hashToken(token),
        devId,
        now() + DEV_SESSION_MS,
      ]);
      return token;
    },
    /** Who a cookie belongs to; nobody once banned. */
    session(token: string): string | undefined {
      const r = db.get('SELECT dev_id FROM dev_sessions WHERE hash = ? AND expires_at > ?', [
        hashToken(token),
        now(),
      ]);
      const devId = r === undefined ? undefined : String(r.dev_id);
      return devId === undefined || banOf(devId) !== undefined ? undefined : devId;
    },
    endSession(token: string): void {
      db.run('DELETE FROM dev_sessions WHERE hash = ?', [hashToken(token)]);
    },
    endAll(devId: string): void {
      db.run('DELETE FROM dev_sessions WHERE dev_id = ?', [devId]);
    },
    banOf,
    ban(devId: string, reason: string, by: string): void {
      db.run('INSERT OR REPLACE INTO dev_bans VALUES (?,?,?,?)', [
        devId,
        reason.slice(0, 500) || 'No reason given.',
        now(),
        by,
      ]);
      db.run('DELETE FROM dev_sessions WHERE dev_id = ?', [devId]);
    },
    unban(devId: string): void {
      db.run('DELETE FROM dev_bans WHERE dev_id = ?', [devId]);
    },
  };
}

export type Devs = ReturnType<typeof devsStore>;
