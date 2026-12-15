/**
 * Everything a signed-in user can read or write. The user id is bound once, here, and is part of
 * every statement, so a route cannot reach another account (decision K4).
 */
import {
  AlertSchema,
  DirectorySchema,
  GrantSchema,
  ItemSchema,
  OverlaySchema,
  RecurrenceExceptionSchema,
  TrackerLinkSchema,
  type Directory,
  type EntityType,
  type Item,
} from '@chrono/core';
import type { Change, Conflict, SyncView, Write } from '@chrono/sync';
import type { z } from 'zod';
import type { Db, Row } from './db.js';

const SCHEMAS: Record<EntityType, z.ZodType> = {
  item: ItemSchema,
  directory: DirectorySchema,
  exception: RecurrenceExceptionSchema,
  alert: AlertSchema,
  grant: GrantSchema,
  trackerLink: TrackerLinkSchema,
  overlay: OverlaySchema,
};

export const isValidEntity = (type: EntityType, entity: object): boolean =>
  SCHEMAS[type].safeParse(entity).success;

/** Conversations and the marks of deleted ones; the oldest go first. */
const MAX_CHAT_ROWS = 400;

const parsed = (r: Row): object => JSON.parse(String(r.json)) as object;

export interface DeviceInfo {
  readonly id: string;
  readonly name: string;
  readonly platform: string;
  readonly createdAt: number;
  readonly lastSeenAt: number;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function forUser(db: Db, userId: string) {
  const all = <T extends Row = Row>(sql: string, ...p: (string | number | null)[]): T[] =>
    db.all<T>(sql, [userId, ...p]);
  const get = (sql: string, ...p: (string | number | null)[]) => db.get(sql, [userId, ...p]);
  const run = (sql: string, ...p: (string | number | null)[]) => db.run(sql, [userId, ...p]);

  const state = (): { seq: number; pruned: number } => {
    const r = get('SELECT seq, pruned_seq FROM sync_state WHERE user_id = ?');
    return { seq: Number(r?.seq ?? 0), pruned: Number(r?.pruned_seq ?? 0) };
  };
  const nextSeq = (): number => {
    run(
      'INSERT INTO sync_state(user_id, seq) VALUES (?, 1) ON CONFLICT(user_id) DO UPDATE SET seq = seq + 1',
    );
    return state().seq;
  };

  const view: SyncView = {
    get(type, key) {
      const r = get(
        'SELECT json FROM sync_entities WHERE user_id = ? AND type = ? AND key = ? AND json IS NOT NULL',
        type,
        key,
      );
      return r === undefined ? undefined : parsed(r);
    },
    directories: () =>
      all(
        "SELECT json FROM sync_entities WHERE user_id = ? AND type = 'directory' AND json IS NOT NULL",
      ).map((r) => parsed(r) as Directory),
    itemsIn: (ids) =>
      [...ids].flatMap((id) =>
        all(
          "SELECT json FROM sync_entities WHERE user_id = ? AND type = 'item' AND directory_id = ? AND json IS NOT NULL",
          id,
        ).map((r) => parsed(r) as Item),
      ),
    findExternal(extensionId, externalId) {
      const r = get(
        "SELECT json FROM sync_entities WHERE user_id = ? AND ext_id = ? AND external_id = ? AND type = 'item' AND json IS NOT NULL",
        extensionId,
        externalId,
      );
      return r === undefined ? undefined : (parsed(r) as Item);
    },
  };

  const put = (w: Write, now: number): void => {
    const e = w.entity as
      (Partial<Item> & { source?: { extensionId?: string; externalId?: string } }) | null;
    run(
      `INSERT INTO sync_entities(user_id, type, key, json, seq, directory_id, ext_id, external_id, changed_at)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id, type, key) DO UPDATE SET json=excluded.json, seq=excluded.seq,
         directory_id=excluded.directory_id, ext_id=excluded.ext_id, external_id=excluded.external_id,
         changed_at=excluded.changed_at`,
      w.type,
      w.key,
      e === null ? null : JSON.stringify(e),
      nextSeq(),
      e?.directoryId ?? null,
      e?.source?.extensionId ?? null,
      e?.source?.externalId ?? null,
      now,
    );
  };

  const change = (r: Row): Change => ({
    type: String(r.type) as EntityType,
    key: String(r.key),
    entity: r.json === null ? null : parsed(r),
    seq: Number(r.seq),
  });

  return {
    userId,
    transaction: <T>(fn: () => T): T => db.transaction(fn),

    // ---- sync ---------------------------------------------------------------------------------
    view,
    put,
    /** Re-sends an entity so a device whose change was refused gets the true state again. */
    resend(type: EntityType, key: string): void {
      const exists = get(
        'SELECT 1 AS x FROM sync_entities WHERE user_id = ? AND type = ? AND key = ?',
        type,
        key,
      );
      if (exists === undefined) return;
      const seq = nextSeq();
      db.run('UPDATE sync_entities SET seq = ? WHERE user_id = ? AND type = ? AND key = ?', [
        seq,
        userId,
        type,
        key,
      ]);
    },
    cursor: state,
    changesAfter: (cursor: number, limit: number): Change[] =>
      all(
        'SELECT type, key, json, seq FROM sync_entities WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?',
        cursor,
        limit,
      ).map(change),
    currentOf: (type: 'item' | 'directory', keys: readonly string[]): Change[] =>
      all(
        `SELECT type, key, json, seq FROM sync_entities WHERE user_id = ? AND type = ? AND json IS NOT NULL
           AND key IN (SELECT value FROM json_each(?))`,
        type,
        JSON.stringify(keys),
      ).map(change),
    /** Reminders, exceptions, links and overlays of these items. */
    recordsOf: (itemIds: readonly string[]): Change[] =>
      all(
        `SELECT type, key, json, seq FROM sync_entities WHERE user_id = ? AND json IS NOT NULL
           AND type IN ('exception', 'alert', 'trackerLink', 'overlay')
           AND COALESCE(json_extract(json, '$.itemId'), json_extract(json, '$.seriesId'))
             IN (SELECT value FROM json_each(?))`,
        JSON.stringify(itemIds),
      ).map(change),
    conflictsBetween: (after: number, upTo: number): Conflict[] =>
      all(
        'SELECT * FROM conflicts WHERE user_id = ? AND seq > ? AND seq <= ? ORDER BY seq',
        after,
        upTo,
      ).map((r) => ({
        id: String(r.id),
        type: String(r.type) as EntityType,
        key: String(r.key),
        field: String(r.field),
        kept: JSON.parse(String(r.kept)) as unknown,
        lost: JSON.parse(String(r.lost)) as unknown,
        deviceId: String(r.device_id),
        createdAt: String(r.created_at),
      })),
    addConflict(c: Conflict): void {
      run(
        'INSERT INTO conflicts(user_id, id, seq, type, key, field, kept, lost, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        c.id,
        nextSeq(),
        c.type,
        c.key,
        c.field,
        JSON.stringify(c.kept),
        JSON.stringify(c.lost),
        c.deviceId,
        c.createdAt,
      );
    },
    opResult(opId: string): Row | undefined {
      return get('SELECT * FROM sync_ops WHERE user_id = ? AND op_id = ?', opId);
    },
    saveOpResult(
      opId: string,
      status: string,
      code: string | undefined,
      message: string | undefined,
      now: number,
    ): void {
      run(
        'INSERT INTO sync_ops(user_id, op_id, status, code, message, at) VALUES (?,?,?,?,?,?)',
        opId,
        status,
        code ?? null,
        message ?? null,
        now,
      );
    },
    aliases: (): [string, string][] =>
      all('SELECT from_id, to_id FROM sync_aliases WHERE user_id = ?').map((r) => [
        String(r.from_id),
        String(r.to_id),
      ]),
    saveAlias(from: string, to: string): void {
      run('INSERT OR REPLACE INTO sync_aliases(user_id, from_id, to_id) VALUES (?,?,?)', from, to);
    },
    /** Forgets old tombstones and receipts; devices further behind must start over. */
    prune(before: number): void {
      db.transaction(() => {
        const r = get(
          'SELECT MAX(seq) AS s FROM sync_entities WHERE user_id = ? AND json IS NULL AND changed_at < ?',
          before,
        );
        if (typeof r?.s === 'number') {
          db.run('UPDATE sync_state SET pruned_seq = MAX(pruned_seq, ?) WHERE user_id = ?', [
            r.s,
            userId,
          ]);
          run(
            'DELETE FROM sync_entities WHERE user_id = ? AND json IS NULL AND changed_at < ?',
            before,
          );
        }
        run('DELETE FROM sync_ops WHERE user_id = ? AND at < ?', before);
      });
    },

    // ---- what is coming up --------------------------------------------------------------------
    /**
     * Single events and tasks that start between `from` and `to`, soonest first. Repeating ones are
     * left out: working out their days is the apps' job, not the server's.
     */
    upcoming(from: number, to: number, limit: number): Upcoming[] {
      const found: Upcoming[] = [];
      for (const r of all(
        "SELECT json FROM sync_entities WHERE user_id = ? AND type = 'item' AND json IS NOT NULL",
      )) {
        const i = JSON.parse(String(r.json)) as Partial<Item>;
        const t = i.temporal;
        if (i.id === undefined || i.title === undefined || t === undefined) continue;
        if (i.deletedAt !== undefined || i.recurrence !== undefined) continue;
        if (i.status === 'completed' || i.status === 'cancelled') continue;
        const startMs =
          t.shape === 'moment'
            ? Date.parse(t.at)
            : t.shape === 'interval'
              ? Date.parse(t.start)
              : Date.parse(`${t.startDate}T00:00:00Z`);
        const endMs = t.shape === 'interval' ? Date.parse(t.end) : null;
        if (!Number.isFinite(startMs) || startMs < from || startMs >= to) continue;
        found.push({
          id: i.id,
          title: i.title,
          startMs,
          endMs,
          allDay: t.shape === 'calendar_period',
          zone: t.shape === 'moment' ? t.zone : t.shape === 'interval' ? t.startZone : 'UTC',
        });
      }
      return found.sort((a, b) => a.startMs - b.startMs).slice(0, limit);
    },

    // ---- devices ------------------------------------------------------------------------------
    devices: (): DeviceInfo[] =>
      all('SELECT * FROM devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at').map(
        (r) => ({
          id: String(r.id),
          name: String(r.name),
          platform: String(r.platform),
          createdAt: Number(r.created_at),
          lastSeenAt: Number(r.last_seen_at),
        }),
      ),
    renameDevice: (id: string, name: string): boolean =>
      db.run('UPDATE devices SET name = ? WHERE user_id = ? AND id = ?', [name, userId, id]) > 0,
    revokeDevice(id: string, wipe: boolean, now: number): boolean {
      return (
        db.run(
          'UPDATE devices SET revoked_at = ?, wipe = ? WHERE user_id = ? AND id = ? AND revoked_at IS NULL',
          [now, wipe ? 1 : 0, userId, id],
        ) > 0
      );
    },

    // ---- extensions ---------------------------------------------------------------------------
    installations: (): { id: string; data: unknown; updatedAt: number }[] =>
      all('SELECT * FROM installations WHERE user_id = ? ORDER BY id').map((r) => ({
        id: String(r.id),
        data: JSON.parse(String(r.json)) as unknown,
        updatedAt: Number(r.updated_at),
      })),
    putInstallation(id: string, data: unknown, now: number): void {
      run(
        `INSERT INTO installations(user_id, id, json, updated_at) VALUES (?,?,?,?)
         ON CONFLICT(user_id, id) DO UPDATE SET json=excluded.json, updated_at=excluded.updated_at`,
        id,
        JSON.stringify(data),
        now,
      );
    },
    removeInstallation: (id: string): boolean =>
      run('DELETE FROM installations WHERE user_id = ? AND id = ?', id) > 0,
    /** One device at a time runs a given background job (decision K6). */
    lease(installationId: string, jobId: string, deviceId: string, now: number, ttlMs: number) {
      return db.transaction(() => {
        const r = get(
          'SELECT device_id, expires_at FROM job_leases WHERE user_id = ? AND installation_id = ? AND job_id = ?',
          installationId,
          jobId,
        );
        if (r !== undefined && r.device_id !== deviceId && Number(r.expires_at) > now) {
          return { granted: false, holder: String(r.device_id), expiresAt: Number(r.expires_at) };
        }
        run(
          'INSERT OR REPLACE INTO job_leases(user_id, installation_id, job_id, device_id, expires_at) VALUES (?,?,?,?,?)',
          installationId,
          jobId,
          deviceId,
          now + ttlMs,
        );
        return { granted: true, holder: deviceId, expiresAt: now + ttlMs };
      });
    },

    // ---- files --------------------------------------------------------------------------------
    file(sha256: string): { size: number; mime: string } | undefined {
      const r = get('SELECT size, mime FROM files WHERE user_id = ? AND sha256 = ?', sha256);
      return r === undefined ? undefined : { size: Number(r.size), mime: String(r.mime) };
    },
    filesBytes: (): number =>
      Number(get('SELECT COALESCE(SUM(size), 0) AS n FROM files WHERE user_id = ?')?.n ?? 0),
    addFile(sha256: string, size: number, mime: string, now: number): void {
      run(
        'INSERT OR IGNORE INTO files(user_id, sha256, size, mime, created_at) VALUES (?,?,?,?,?)',
        sha256,
        size,
        mime,
        now,
      );
    },

    // ---- AI usage -----------------------------------------------------------------------------
    aiRequests: (day: string, bucket: string): number =>
      Number(
        get(
          'SELECT requests FROM ai_usage WHERE user_id = ? AND day = ? AND bucket = ?',
          day,
          bucket,
        )?.requests ?? 0,
      ),
    aiRecord(day: string, bucket: string, requests: number, input: number, output: number): void {
      run(
        `INSERT INTO ai_usage(user_id, day, bucket, requests, input_tokens, output_tokens) VALUES (?,?,?,?,?,?)
         ON CONFLICT(user_id, day, bucket) DO UPDATE SET requests = requests + excluded.requests,
           input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`,
        day,
        bucket,
        requests,
        input,
        output,
      );
    },
    aiUsage: (day: string) =>
      all(
        'SELECT bucket, requests, input_tokens, output_tokens FROM ai_usage WHERE user_id = ? AND day = ?',
        day,
      ),
    /** Counts a model call within one turn; returns the call number, or undefined if it is over. */
    aiTurn(turnId: string, now: number, maxCalls: number, maxMs: number): number | undefined {
      return db.transaction(() => {
        const r = get(
          'SELECT calls, started_at FROM ai_turns WHERE user_id = ? AND turn_id = ?',
          turnId,
        );
        const calls = Number(r?.calls ?? 0) + 1;
        if (calls > maxCalls || (r !== undefined && now - Number(r.started_at) > maxMs)) {
          return undefined;
        }
        run(
          'INSERT OR REPLACE INTO ai_turns(user_id, turn_id, calls, started_at) VALUES (?,?,?,?)',
          turnId,
          calls,
          Number(r?.started_at ?? now),
        );
        return calls;
      });
    },

    // ---- account ------------------------------------------------------------------------------
    exportData() {
      return {
        entities: all(
          'SELECT type, key, json, seq FROM sync_entities WHERE user_id = ? AND json IS NOT NULL ORDER BY seq',
        ).map(change),
        conflicts: this.conflictsBetween(0, state().seq),
        installations: this.installations(),
        devices: this.devices(),
        conversations: all(
          'SELECT json FROM assistant_threads WHERE user_id = ? AND json IS NOT NULL ORDER BY changed_at',
        ).map((r) => JSON.parse(String(r.json)) as unknown),
        files: all('SELECT sha256, size, mime FROM files WHERE user_id = ?'),
      };
    },
    /** Where the person put their tabs: one document, replaced as a whole (prompt 15 §8). */
    layout(): { rev: number; layout: unknown } | undefined {
      const row = get('SELECT json, rev FROM user_layout WHERE user_id = ?');
      return row === undefined
        ? undefined
        : { rev: Number(row.rev), layout: JSON.parse(String(row.json)) as unknown };
    },
    saveLayout(layout: unknown): number {
      const rev = (this.layout()?.rev ?? 0) + 1;
      run(
        'INSERT OR REPLACE INTO user_layout(user_id, json, rev) VALUES (?, ?, ?)',
        JSON.stringify(layout),
        rev,
      );
      return rev;
    },
    /**
     * Assistant conversations, one document each. A deleted one stays as an empty row, so the
     * person's other devices learn to drop it instead of sending it back.
     */
    chats(): { id: string; changedAt: number; deleted: boolean }[] {
      return all(
        'SELECT id, changed_at, json IS NULL AS gone FROM assistant_threads WHERE user_id = ? ORDER BY changed_at DESC',
      ).map((r) => ({
        id: String(r.id),
        changedAt: Number(r.changed_at),
        deleted: Number(r.gone) === 1,
      }));
    },
    chat(id: string): { changedAt: number; data: unknown } | undefined {
      const row = get(
        'SELECT changed_at, json FROM assistant_threads WHERE user_id = ? AND id = ? AND json IS NOT NULL',
        id,
      );
      return row === undefined
        ? undefined
        : { changedAt: Number(row.changed_at), data: JSON.parse(String(row.json)) as unknown };
    },
    /** Stores a conversation (`null` deletes it) unless a newer change is already there. */
    saveChat(id: string, changedAt: number, data: unknown): void {
      run(
        `INSERT INTO assistant_threads(user_id, id, changed_at, json) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET changed_at = excluded.changed_at, json = excluded.json
         WHERE excluded.changed_at >= assistant_threads.changed_at`,
        id,
        changedAt,
        data === null ? null : JSON.stringify(data),
      );
      run(
        `DELETE FROM assistant_threads WHERE user_id = ? AND id IN (
           SELECT id FROM assistant_threads WHERE user_id = ? ORDER BY changed_at DESC
           LIMIT -1 OFFSET ${String(MAX_CHAT_ROWS)})`,
        userId,
      );
    },
    deleteEverything(): void {
      db.transaction(() => {
        for (const table of [
          'devices',
          'refresh_used',
          'auth_codes',
          'sync_state',
          'sync_entities',
          'sync_ops',
          'sync_aliases',
          'conflicts',
          'installations',
          'job_leases',
          'files',
          'ai_usage',
          'ai_turns',
          'user_layout',
          'assistant_threads',
        ]) {
          run(`DELETE FROM ${table} WHERE user_id = ?`);
        }
      });
    },
  };
}

export interface Upcoming {
  readonly id: string;
  readonly title: string;
  readonly startMs: number;
  readonly endMs: number | null;
  readonly allDay: boolean;
  readonly zone: string;
}

export type UserData = ReturnType<typeof forUser>;

/** The few things that span accounts: the AI kill switch and housekeeping. */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function allUsers(db: Db) {
  return {
    aiRequests: (day: string): number =>
      Number(
        db.get('SELECT COALESCE(SUM(requests), 0) AS n FROM ai_usage WHERE day = ?', [day])?.n ?? 0,
      ),
    prune(before: number): void {
      for (const r of db.all('SELECT user_id FROM sync_state')) {
        forUser(db, String(r.user_id)).prune(before);
      }
    },
  };
}
