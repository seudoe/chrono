/**
 * Events an extension provides (holidays, contests): it hands over the whole set and this makes
 * the database match it. They are ordinary items with `syncMode: 'subscription'`, so views,
 * search and reminders need nothing special, but they never enter the sync outbox.
 */
import {
  OpBuilder,
  domainError,
  err,
  isProvided,
  newItemId,
  newOpGroupId,
  newOpId,
  ok,
  type DeviceId,
  type Item,
  type Operation,
  type Principal,
  type UserId,
} from '@kalends/core';
import type { ProvidedEvent, ProvidedResult } from '@kalends/protocol';
import type { Db } from './db.js';
import { extError, type ExtError, type ExtResult } from './errors.js';
import { applyOperations, type PipelineDeps } from './pipeline.js';
import { parseItem } from './store.js';

export interface ProvidedContext {
  readonly deps: PipelineDeps;
  readonly userId: UserId;
  readonly deviceId: DeviceId;
  readonly extId: string;
  readonly mountDirectoryId: string | null;
  /** Whether the person trashed this item themselves; such an event stays away. */
  readonly trashedByExtension: (item: Item) => boolean;
  /** Re-checked inside the write transaction, so a revoked extension writes nothing. */
  readonly allowed: (db: Db) => boolean;
}

/** When each extension last delivered its events, for "Updated 3 days ago". */
export const providedAtKey = (extId: string): string => `provided_at:${extId}`;

const externalId = (collection: string, id: string): string => `provided:${collection}:${id}`;

/** What the extension decides on every delivery. Anything not listed stays as the person left it. */
const REPLACED = [
  'title',
  'description',
  'location',
  'url',
  'temporal',
  'recurrence',
  'semanticType',
  'availability',
  'tags',
] as const;

const BATCH = 200;

/** Removes items and everything that hangs off them, leaving no trace in the log. */
export function purgeItems(db: Db, ids: readonly string[]): void {
  if (ids.length === 0) return;
  db.immediate(() => {
    for (const id of ids) {
      db.run(`DELETE FROM outbox WHERE op_id IN (SELECT op_id FROM oplog WHERE entity_id = ?)`, [
        id,
      ]);
      db.run('DELETE FROM oplog WHERE entity_id = ?', [id]);
      db.run('DELETE FROM recurrence_exceptions WHERE series_id = ?', [id]);
      db.run('DELETE FROM alerts WHERE item_id = ?', [id]);
      db.run('DELETE FROM tracker_links WHERE item_id = ? OR tracker_id = ?', [id, id]);
      db.run('DELETE FROM overlays WHERE item_id = ?', [id]);
      db.run('DELETE FROM items WHERE id = ?', [id]);
    }
  });
}

/** Every provided item of an extension, in the Trash or not. */
export function providedItems(db: Db, extId: string): Item[] {
  return db
    .all('SELECT json FROM items WHERE source_extension_id = ?', [extId])
    .map((r) => parseItem(r.json))
    .filter(isProvided);
}

export function setProvided(
  c: ProvidedContext,
  collection: string,
  events: readonly ProvidedEvent[],
  allowEmpty: boolean,
): ExtResult<ProvidedResult> {
  const { deps } = c;
  const actor: Principal = { type: 'installation', id: c.extId as never };
  const prefix = externalId(collection, '');
  const existing = new Map(
    providedItems(deps.db, c.extId)
      .filter((it) => it.source.externalId?.startsWith(prefix) === true)
      .map((it) => [it.source.externalId ?? '', it]),
  );

  const wanted = new Map<string, ProvidedEvent>();
  for (const e of events) {
    const key = externalId(collection, e.id);
    if (wanted.has(key)) {
      return err(extError('VALIDATION_FAILED', `Two events have the id "${e.id}".`));
    }
    wanted.set(key, e);
  }

  if (events.length === 0 && !allowEmpty && existing.size > 0) {
    return ok({ added: 0, updated: 0, removed: 0, unchanged: existing.size, keptPrevious: true });
  }

  const now = deps.now();
  const b = new OpBuilder({
    actor,
    deviceId: c.deviceId,
    groupId: newOpGroupId(deps.ids),
    now,
    newOpId: () => newOpId(deps.ids),
  });
  const ops: Operation[] = [];
  const result = { added: 0, updated: 0, removed: 0, unchanged: 0, keptPrevious: false };

  for (const [key, event] of wanted) {
    const { id: _id, ...fields } = event;
    const before = existing.get(key);
    if (before === undefined) {
      ops.push(
        b.createItem({
          tags: [],
          availability: 'free',
          semanticType: 'event',
          ...fields,
          priority: 2,
          status: 'planned',
          directoryId: c.mountDirectoryId,
          id: newItemId(deps.ids),
          ownerScope: { type: 'user', id: c.userId },
          createdBy: { type: 'installation', id: c.extId },
          source: { kind: 'extension', extensionId: c.extId, externalId: key },
          managedBy: null,
          syncMode: 'subscription',
          locked: true,
          metadata: {},
          revision: 0,
          createdAt: now,
          updatedAt: now,
        } as unknown as Item),
      );
      result.added++;
      continue;
    }
    let base = before;
    let restored = false;
    if (before.deletedAt !== undefined) {
      if (!c.trashedByExtension(before)) {
        result.unchanged++;
        continue;
      }
      ops.push(b.restoreItem(before));
      base = { ...before, deletedAt: undefined, revision: before.revision + 1 };
      restored = true;
    }
    const next: Record<string, unknown> = { ...base };
    for (const k of REPLACED) {
      const v = fields[k];
      if (v !== undefined) next[k] = v;
      else if (k === 'description' || k === 'location' || k === 'url' || k === 'recurrence') {
        Reflect.deleteProperty(next, k);
      }
    }
    const patch = b.patchItem(base, next as unknown as Item);
    if (patch !== undefined) ops.push(patch);
    if (patch !== undefined || restored) result.updated++;
    else result.unchanged++;
  }

  // What is no longer in the set is gone for good: it was never the person's to keep.
  const gone = [...existing].filter(([key]) => !wanted.has(key)).map(([, it]) => it);
  for (const it of gone) if (it.deletedAt === undefined) ops.push(b.deleteItem(it));
  result.removed = gone.length;

  for (let at = 0; at < ops.length; at += BATCH) {
    const group = newOpGroupId(deps.ids);
    const part = ops.slice(at, at + BATCH).map((o) => ({ ...o, groupId: group }));
    const r = applyOperations(deps, actor, part, {
      origin: 'extension',
      authorize: (db) =>
        c.allowed(db) ? undefined : domainError('ACL_DENIED', 'This extension may not do that.'),
    });
    if (!r.ok) return err(r.error as ExtError);
  }
  purgeItems(
    deps.db,
    gone.map((it) => it.id),
  );
  deps.db.run('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)', [
    providedAtKey(c.extId),
    now,
  ]);
  return ok(result);
}
