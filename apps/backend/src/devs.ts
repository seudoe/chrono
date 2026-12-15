/** Developers' browser sessions and bans. The accounts themselves are in `auth-dev.db`. */
import { hashToken, secretToken } from './auth.js';
import type { Db } from './storage/index.js';

export const DEV_SESSION_MS = 7 * 24 * 3_600_000;

export interface Ban {
  readonly reason: string;
  readonly at: number;
  readonly by: string;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function devsStore(db: Db, now: () => number) {
  const banOf = async (devId: string): Promise<Ban | undefined> => {
    const r = await db.get('SELECT reason, at, by FROM dev_bans WHERE dev_id = ?', [devId]);
    return r === undefined
      ? undefined
      : { reason: String(r.reason), at: Number(r.at), by: String(r.by) };
  };
  return {
    async startSession(devId: string): Promise<string> {
      const token = secretToken();
      await db.run('DELETE FROM dev_sessions WHERE expires_at <= ?', [now()]);
      await db.run('INSERT INTO dev_sessions VALUES (?,?,?)', [
        hashToken(token),
        devId,
        now() + DEV_SESSION_MS,
      ]);
      return token;
    },
    /** Who a cookie belongs to; nobody once banned. */
    async session(token: string): Promise<string | undefined> {
      const r = await db.get('SELECT dev_id FROM dev_sessions WHERE hash = ? AND expires_at > ?', [
        hashToken(token),
        now(),
      ]);
      const devId = r === undefined ? undefined : String(r.dev_id);
      return devId === undefined || (await banOf(devId)) !== undefined ? undefined : devId;
    },
    async endSession(token: string): Promise<void> {
      await db.run('DELETE FROM dev_sessions WHERE hash = ?', [hashToken(token)]);
    },
    async endAll(devId: string): Promise<void> {
      await db.run('DELETE FROM dev_sessions WHERE dev_id = ?', [devId]);
    },
    banOf,
    async ban(devId: string, reason: string, by: string): Promise<void> {
      await db.run(
        `INSERT INTO dev_bans VALUES (?,?,?,?)
         ON CONFLICT(dev_id) DO UPDATE SET reason = excluded.reason, at = excluded.at, by = excluded.by`,
        [devId, reason.slice(0, 500) || 'No reason given.', now(), by],
      );
      await db.run('DELETE FROM dev_sessions WHERE dev_id = ?', [devId]);
    },
    async unban(devId: string): Promise<void> {
      await db.run('DELETE FROM dev_bans WHERE dev_id = ?', [devId]);
    },
  };
}

export type Devs = ReturnType<typeof devsStore>;
