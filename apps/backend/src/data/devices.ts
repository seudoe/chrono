/**
 * Sign-in flows, one-time codes and device sessions. Lookups here are by secret hash, before a
 * user is known; everything after sign-in goes through `forUser`.
 */
import type { Db } from '../storage/index.js';

export interface Flow {
  readonly challenge: string;
  readonly redirectUri: string;
  readonly deviceName: string;
  readonly platform: string;
}

export interface Session {
  readonly userId: string;
  readonly deviceId: string;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function devicesStore(db: Db) {
  const flow = (r: Record<string, unknown>): Flow => ({
    challenge: String(r.challenge),
    redirectUri: String(r.redirect_uri),
    deviceName: String(r.device_name),
    platform: String(r.platform),
  });
  const session = (r: Record<string, unknown>): Session => ({
    userId: String(r.user_id),
    deviceId: String(r.device_id ?? r.id),
  });

  return {
    async saveFlow(id: string, state: string, f: Flow, expiresAt: number): Promise<void> {
      await db.run('INSERT INTO auth_flows VALUES (?,?,?,?,?,?,?)', [
        id,
        f.challenge,
        state,
        f.redirectUri,
        f.deviceName,
        f.platform,
        expiresAt,
      ]);
    },
    async flow(id: string, now: number): Promise<(Flow & { state: string }) | undefined> {
      const r = await db.get('SELECT * FROM auth_flows WHERE id = ? AND expires_at > ?', [id, now]);
      return r === undefined ? undefined : { ...flow(r), state: String(r.state) };
    },
    async dropFlow(id: string): Promise<void> {
      await db.run('DELETE FROM auth_flows WHERE id = ?', [id]);
    },
    async saveCode(hash: string, userId: string, f: Flow, expiresAt: number): Promise<void> {
      await db.run('INSERT INTO auth_codes VALUES (?,?,?,?,?,?,?)', [
        hash,
        userId,
        f.challenge,
        f.redirectUri,
        f.deviceName,
        f.platform,
        expiresAt,
      ]);
    },
    /** A code works once, whether or not the rest of the exchange succeeds. */
    async takeCode(hash: string, now: number): Promise<(Flow & { userId: string }) | undefined> {
      // One statement takes the row, so two requests with the same code cannot both get it.
      const r = (await db.all('DELETE FROM auth_codes WHERE hash = ? RETURNING *', [hash]))[0];
      if (r === undefined || Number(r.expires_at) <= now) return undefined;
      return { ...flow(r), userId: String(r.user_id) };
    },
    async create(
      s: Session,
      f: Pick<Flow, 'deviceName' | 'platform'>,
      refreshHash: string,
      now: number,
      refreshExpiresAt: number,
    ): Promise<void> {
      await db.run(
        `INSERT INTO devices(user_id, id, name, platform, created_at, last_seen_at, refresh_hash, refresh_expires_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        [s.userId, s.deviceId, f.deviceName, f.platform, now, now, refreshHash, refreshExpiresAt],
      );
    },
    /** Swaps a refresh token. A token that was already swapped revokes its device. */
    rotate(
      oldHash: string,
      newHash: string,
      now: number,
      expiresAt: number,
    ): Promise<Session | 'reused' | 'invalid'> {
      return db.transaction(
        async (tx) => {
          const used = await tx.get('SELECT * FROM refresh_used WHERE hash = ?', [oldHash]);
          if (used !== undefined) {
            const s = session(used);
            await tx.run(
              'UPDATE devices SET revoked_at = ?, refresh_hash = NULL WHERE user_id = ? AND id = ?',
              [now, s.userId, s.deviceId],
            );
            return 'reused';
          }
          const d = await tx.get(
            'SELECT * FROM devices WHERE refresh_hash = ? AND revoked_at IS NULL AND refresh_expires_at > ?',
            [oldHash, now],
          );
          if (d === undefined) return 'invalid';
          const s = session(d);
          await tx.run('INSERT INTO refresh_used VALUES (?,?,?,?)', [
            oldHash,
            s.userId,
            s.deviceId,
            now,
          ]);
          await tx.run(
            'UPDATE devices SET refresh_hash = ?, refresh_expires_at = ?, last_seen_at = ? WHERE user_id = ? AND id = ?',
            [newHash, expiresAt, now, s.userId, s.deviceId],
          );
          return s;
        },
        { lock: `refresh:${oldHash}` },
      );
    },
    /** Whether this device may still act, and whether it was told to erase itself. */
    async status(s: Session): Promise<'active' | 'revoked' | 'wipe'> {
      const d = await db.get('SELECT revoked_at, wipe FROM devices WHERE user_id = ? AND id = ?', [
        s.userId,
        s.deviceId,
      ]);
      if (d === undefined) return 'revoked';
      if (Number(d.wipe) === 1) return 'wipe';
      return d.revoked_at === null ? 'active' : 'revoked';
    },
    async statusByRefresh(hash: string): Promise<'wipe' | undefined> {
      const d = await db.get(
        `SELECT d.wipe FROM devices d JOIN refresh_used u ON u.user_id = d.user_id AND u.device_id = d.id
         WHERE u.hash = ? UNION SELECT wipe FROM devices WHERE refresh_hash = ?`,
        [hash, hash],
      );
      return Number(d?.wipe) === 1 ? 'wipe' : undefined;
    },
  };
}

export type DevicesStore = ReturnType<typeof devicesStore>;
