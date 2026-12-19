/** People's browser sessions for the website. The accounts themselves are in `auth-user.db`. */
import { hashToken, secretToken } from './auth.js';
import type { Db } from './storage/index.js';

export const PERSON_SESSION_MS = 30 * 24 * 3_600_000;
/** The cookie that says who is browsing; it never opens a developer or admin page. */
export const PERSON_COOKIE = 'synqroy_user';

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function peopleStore(db: Db, now: () => number) {
  return {
    async startSession(userId: string): Promise<string> {
      const token = secretToken();
      await db.run('DELETE FROM user_sessions WHERE expires_at <= ?', [now()]);
      await db.run('INSERT INTO user_sessions VALUES (?,?,?)', [
        hashToken(token),
        userId,
        now() + PERSON_SESSION_MS,
      ]);
      return token;
    },
    /** Who a cookie belongs to. */
    async session(token: string): Promise<string | undefined> {
      const r = await db.get(
        'SELECT user_id FROM user_sessions WHERE hash = ? AND expires_at > ?',
        [hashToken(token), now()],
      );
      return r === undefined ? undefined : String(r.user_id);
    },
    async endSession(token: string): Promise<void> {
      await db.run('DELETE FROM user_sessions WHERE hash = ?', [hashToken(token)]);
    },
    async endAll(userId: string): Promise<void> {
      await db.run('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
    },
  };
}

export type People = ReturnType<typeof peopleStore>;
