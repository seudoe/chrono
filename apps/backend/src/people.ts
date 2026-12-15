/** People's browser sessions for the website. The accounts themselves are in `auth-user.db`. */
import { hashToken, secretToken } from './auth.js';
import type { Db } from './data/db.js';

export const PERSON_SESSION_MS = 30 * 24 * 3_600_000;
/** The cookie that says who is browsing; it never opens a developer or admin page. */
export const PERSON_COOKIE = 'kalends_user';

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function peopleStore(db: Db, now: () => number) {
  return {
    startSession(userId: string): string {
      const token = secretToken();
      db.run('DELETE FROM user_sessions WHERE expires_at <= ?', [now()]);
      db.run('INSERT INTO user_sessions VALUES (?,?,?)', [
        hashToken(token),
        userId,
        now() + PERSON_SESSION_MS,
      ]);
      return token;
    },
    /** Who a cookie belongs to. */
    session(token: string): string | undefined {
      const r = db.get('SELECT user_id FROM user_sessions WHERE hash = ? AND expires_at > ?', [
        hashToken(token),
        now(),
      ]);
      return r === undefined ? undefined : String(r.user_id);
    },
    endSession(token: string): void {
      db.run('DELETE FROM user_sessions WHERE hash = ?', [hashToken(token)]);
    },
    endAll(userId: string): void {
      db.run('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
    },
  };
}

export type People = ReturnType<typeof peopleStore>;
