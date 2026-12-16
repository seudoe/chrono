import { describe, expect, it } from 'vitest';
import { makeItem } from '../../test/fixtures.js';
import type { Item } from '../model/item.js';
import type { Principal } from '../model/principal.js';
import { isProvided, lockViolation } from './lock.js';
import { emptyState, type Operation, type OpsState } from './types.js';

const user = { type: 'user', id: 'u' } as unknown as Principal;
const maker = { type: 'installation', id: 'acme.contests' } as unknown as Principal;
const other = { type: 'installation', id: 'acme.other' } as unknown as Principal;

const locked: Item = {
  ...makeItem(),
  locked: true,
  source: { kind: 'extension', extensionId: 'acme.contests' },
} as unknown as Item;
const { locked: _drop, ...unlocked } = locked;

const state = (item: Item): OpsState => ({
  ...emptyState(),
  items: new Map([[item.id, item]]),
});
const op = (body: unknown): Operation =>
  ({ entity: { type: 'item', id: locked.id }, ...(body as object) }) as unknown as Operation;
const patch = (after: object, absentAfter: string[] = []) =>
  op({ kind: 'item.patch', payload: { before: {}, after, absentAfter } });
const override = (next: object, prev: object | null = null) =>
  op({
    kind: 'exception.upsert',
    payload: {
      before: prev === null ? null : { override: prev },
      after: { seriesId: locked.id, override: next },
    },
  });
const check = (o: Operation, actor = user, item: Item = locked) =>
  lockViolation(actor, state(item), [o])?.code;

describe('lockViolation', () => {
  it.each(['title', 'description', 'location', 'url', 'temporal', 'recurrence'])(
    'keeps %s for the extension',
    (field) => {
      expect(check(patch({ [field]: 'x' }))).toBe('ITEM_LOCKED');
      expect(check(patch({ [field]: 'x' }), other)).toBe('ITEM_LOCKED');
      expect(check(patch({ [field]: 'x' }), { type: 'ai' })).toBe('ITEM_LOCKED');
      expect(check(patch({ [field]: 'x' }), maker)).toBeUndefined();
      expect(check(patch({ [field]: 'x' }), user, unlocked as Item)).toBeUndefined();
    },
  );

  it.each(['color', 'status', 'priority', 'tags', 'availability'])('leaves %s to you', (field) => {
    expect(check(patch({ [field]: 'x' }))).toBeUndefined();
  });

  it('cannot be got round by removing a field or the lock itself', () => {
    expect(check(patch({}, ['location']))).toBe('ITEM_LOCKED');
    expect(check(patch({}, ['locked']))).toBe('ITEM_LOCKED');
  });

  it('lets nobody else lock an item or call it provided', () => {
    expect(check(patch({ locked: true }), user, unlocked as Item)).toBe('ITEM_LOCKED');
    expect(check(patch({ syncMode: 'subscription' }), user, unlocked as Item)).toBe('ITEM_LOCKED');
    const create = op({ kind: 'item.create', payload: { item: locked } });
    expect(check(create)).toBe('ITEM_LOCKED');
    expect(check(create, maker)).toBeUndefined();
  });

  it('allows deleting, restoring and moving', () => {
    for (const kind of ['item.delete', 'item.restore', 'item.move']) {
      expect(check(op({ kind, payload: {} }))).toBeUndefined();
    }
  });

  it('applies to one occurrence of a series too', () => {
    expect(check(override({ title: 'mine' }))).toBe('ITEM_LOCKED');
    expect(check(override({ status: 'completed' }))).toBeUndefined();
    expect(check(override({ status: 'completed', title: 'a' }, { title: 'a' }))).toBeUndefined();
    expect(check(override({ status: 'completed' }, { title: 'a' }))).toBe('ITEM_LOCKED');
    const skip = op({
      kind: 'exception.upsert',
      payload: { before: null, after: { seriesId: locked.id } },
    });
    expect(check(skip)).toBeUndefined();
  });

  it('knows a provided item by its sync mode', () => {
    expect(isProvided({ syncMode: 'subscription' })).toBe(true);
    expect(isProvided({ syncMode: 'none' })).toBe(false);
  });
});
