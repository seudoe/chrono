/**
 * Locked and provided items. An extension may lock an item it created; from then on only that
 * extension changes what the item is and when it happens. Everything else about the item (colour,
 * reminders, status, folder, deleting it) stays the owner's.
 *
 * A provided item is a locked item that also never leaves the device: `syncMode: 'subscription'`.
 */
import type { Item } from '../model/item.js';
import { domainError, type DomainError } from '../result/result.js';
import type { Principal } from '../model/principal.js';
import type { Operation, OpsState } from './types.js';

/** What a locked item's extension keeps to itself. */
export const LOCKED_FIELDS = [
  'title',
  'description',
  'location',
  'url',
  'temporal',
  'recurrence',
  'locked',
  'syncMode',
  'source',
  'managedBy',
] as const;

/** An item that lives on this device only and is replaced by its extension. */
export const isProvided = (item: Pick<Item, 'syncMode'>): boolean =>
  item.syncMode === 'subscription';

const locks = new Set<string>(LOCKED_FIELDS);

function isMaker(actor: Principal, item: Item): boolean {
  return (
    actor.type === 'installation' &&
    item.source.kind === 'extension' &&
    item.source.extensionId === actor.id
  );
}

function refused(item: Item): DomainError {
  return domainError(
    'ITEM_LOCKED',
    'This event is kept in sync by an extension, so its details cannot be edited. Make a copy and edit that.',
    { itemId: item.id },
  );
}

/**
 * The first operation in `ops` that would change a locked item on behalf of anyone but the
 * extension that made it, as an error. `before` must hold the items the operations touch,
 * including the series of any recurrence exception.
 */
export function lockViolation(
  actor: Principal,
  before: OpsState,
  ops: readonly Operation[],
): DomainError | undefined {
  for (const op of ops) {
    if (op.kind === 'item.create') {
      const it = op.payload.item;
      if ((it.locked === true || isProvided(it)) && !isMaker(actor, it)) return refused(it);
    } else if (op.kind === 'item.patch') {
      const it = before.items.get(op.entity.id);
      if (it === undefined || isMaker(actor, it)) continue;
      const keys = [...Object.keys(op.payload.after), ...(op.payload.absentAfter ?? [])];
      if (it.locked === true) {
        if (keys.some((k) => locks.has(k))) return refused(it);
      } else if (op.payload.after.locked === true || op.payload.after.syncMode === 'subscription') {
        return refused(it);
      }
    } else if (op.kind === 'exception.upsert') {
      const it = before.items.get(op.payload.after.seriesId);
      if (it?.locked !== true || isMaker(actor, it)) continue;
      const next = op.payload.after.override;
      const prev = op.payload.before?.override;
      if (next === undefined) continue; // Skipping one occurrence is deleting it.
      const keys = new Set([...Object.keys(next), ...Object.keys(prev ?? {})]);
      for (const k of keys) {
        if (!locks.has(k)) continue;
        const key = k as keyof typeof next;
        if (JSON.stringify(next[key]) !== JSON.stringify(prev?.[key])) return refused(it);
      }
    }
  }
  return undefined;
}
