import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { I, USER, dirId, ext, itemId, makeDir, makeItem } from '../../test/fixtures.js';
import { createSequentialIdGenerator, newOpGroupId, newOpId, type DeviceId } from '../ids/ids.js';
import { planDelete, treeOf } from '../tree/tree.js';
import type { Item } from '../model/item.js';
import {
  OpBuilder,
  emptyState,
  invert,
  planUndo,
  planUninstall,
  reduce,
  reduceAll,
  type OpContext,
  type OpMeta,
  type Operation,
  type OpsState,
} from './index.js';

const gen = createSequentialIdGenerator();
const ctxAt = (now: string): OpContext => ({
  actor: { type: 'user', id: USER },
  deviceId: 'dev-1' as DeviceId,
  groupId: newOpGroupId(gen),
  now: I(now),
  newOpId: () => newOpId(gen),
});

const metaOf = (ctx: OpContext): OpMeta => ({
  opId: newOpId(gen),
  groupId: ctx.groupId,
  actor: ctx.actor,
  deviceId: ctx.deviceId,
  createdAt: ctx.now,
});

const must = (s: ReturnType<typeof reduce>): OpsState => {
  if (!s.ok) throw new Error(s.error.message);
  return s.value;
};
const withItems = (items: Item[], dirs = [makeDir(1, null, 'Work')]): OpsState => ({
  ...emptyState(),
  items: new Map(items.map((i) => [i.id, i])),
  directories: new Map(dirs.map((d) => [d.id, d])),
});

/** State equality ignoring revision/updatedAt bookkeeping and tombstones. */
const strip = (s: OpsState) => {
  const clean = <T extends { revision?: number; updatedAt?: string }>(m: ReadonlyMap<string, T>) =>
    [...m.entries()]
      .map(([k, v]) => {
        const { revision: _r, updatedAt: _u, ...rest } = v;
        return [k, rest] as const;
      })
      .sort(([a], [b]) => a.localeCompare(b));
  return { items: clean(s.items), dirs: clean(s.directories) };
};

describe('reduce', () => {
  const item = makeItem({ id: itemId(1), title: 'Old', priority: 2 });

  it('creates, patches, and bumps revision', () => {
    const b = new OpBuilder(ctxAt('2026-02-01T00:00:00Z'));
    let s = must(reduce(emptyState(), b.createItem(item)));
    const op = b.patchItem(item, { ...item, title: 'New' });
    expect(op?.kind).toBe('item.patch');
    s = must(reduce(s, op!));
    expect(s.items.get(item.id)?.title).toBe('New');
    expect(s.items.get(item.id)?.revision).toBe(item.revision + 1);
  });

  it('patchItem returns undefined when nothing changed', () => {
    const b = new OpBuilder(ctxAt('2026-02-01T00:00:00Z'));
    expect(b.patchItem(item, { ...item })).toBeUndefined();
  });

  it('removes optional fields via absentAfter', () => {
    const withTag = makeItem({ id: itemId(2), location: 'Room 1' });
    const { location: _l, ...without } = withTag;
    const b = new OpBuilder(ctxAt('2026-02-01T00:00:00Z'));
    const op = b.patchItem(withTag, without)!;
    const s = must(reduce(withItems([withTag]), op));
    expect(s.items.get(withTag.id)?.location).toBeUndefined();
  });

  it('rejects a stale baseRevision and missing entities', () => {
    const b = new OpBuilder(ctxAt('2026-02-01T00:00:00Z'));
    const op = b.patchItem({ ...item, revision: 5 }, { ...item, revision: 5, title: 'X' })!;
    const r = reduce(withItems([item]), op);
    expect(!r.ok && r.error.code).toBe('REVISION_CONFLICT');
    const gone = reduce(emptyState(), op);
    expect(!gone.ok && gone.error.code).toBe('NOT_FOUND');
  });

  it('is pure: input state is untouched', () => {
    const s0 = withItems([item]);
    const b = new OpBuilder(ctxAt('2026-02-01T00:00:00Z'));
    reduce(s0, b.deleteItem(item));
    expect(s0.items.get(item.id)?.deletedAt).toBeUndefined();
  });

  it('directory delete cascades and restore reverses it with reparent + rename', () => {
    const d1 = makeDir(1, null, 'Work');
    const d2 = makeDir(2, 1, 'Sub');
    const i1 = makeItem({ id: itemId(1), directoryId: d2.id });
    const s0 = withItems([i1], [d1, d2]);
    const b = new OpBuilder(ctxAt('2026-03-01T00:00:00Z'));
    const plan = planDelete(treeOf([d1, d2]), [i1], d1.id);
    const del = must(reduce(s0, b.deleteDirectory(d1, plan)));
    expect(del.directories.get(d2.id)?.deletedAt).toBeDefined();
    expect(del.items.get(i1.id)?.deletedAt).toBeDefined();
    const rest = must(
      reduce(
        del,
        b.restoreDirectory(del.directories.get(d1.id) as never, {
          ...plan,
          reparentToRoot: true,
          renameTo: 'Work (2)',
        }),
      ),
    );
    expect(rest.directories.get(d1.id)?.name).toBe('Work (2)');
    expect(rest.items.get(i1.id)?.deletedAt).toBeUndefined();
  });
});

describe('invert', () => {
  const d1 = makeDir(1, null, 'Work');
  const d2 = makeDir(2, null, 'Home');
  const base = makeItem({ id: itemId(1), title: 'A', directoryId: d1.id, tags: ['x'] });

  const scenarios: [string, (b: OpBuilder) => Operation][] = [
    ['patch', (b) => b.patchItem(base, { ...base, title: 'B', tags: [], priority: 4 })!],
    ['move', (b) => b.moveItem(base, d2.id)],
    ['delete', (b) => b.deleteItem(base)],
    ['dir rename', (b) => b.renameDirectory(d1, 'Job')],
    ['dir move', (b) => b.moveDirectory(d1, d2.id, 'a5')],
    ['dir patch', (b) => b.patchDirectory(d1, { ...d1, hidden: true, color: '#ff0000' })!],
  ];
  it.each(scenarios)('op then inverse restores state: %s', (_n, mk) => {
    const s0 = withItems([base], [d1, d2]);
    const ctx = ctxAt('2026-04-01T00:00:00Z');
    const op = mk(new OpBuilder(ctx));
    const s1 = must(reduce(s0, op));
    const inv = invert(op, metaOf(ctx));
    const s2 = must(reduce(s1, inv));
    expect(strip(s2)).toEqual(strip(s0));
  });

  it('inverse of create tombstones the entity', () => {
    const ctx = ctxAt('2026-04-01T00:00:00Z');
    const op = new OpBuilder(ctx).createItem(base);
    const s1 = must(reduce(emptyState(), op));
    const s2 = must(reduce(s1, invert(op, metaOf(ctx))));
    expect(s2.items.get(base.id)?.deletedAt).toBeDefined();
  });

  it('property: patch then invert is identity on patchable fields', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }).map((s) => s.trim() || 'x'),
        fc.integer({ min: 0, max: 4 }),
        fc.option(fc.constantFrom('Room', 'Zoom', 'Lab'), { nil: undefined }),
        (title, priority, location) => {
          const after = { ...base, title, priority: priority as Item['priority'] };
          const next: Item = location === undefined ? after : { ...after, location };
          const ctx = ctxAt('2026-04-01T00:00:00Z');
          const op = new OpBuilder(ctx).patchItem(base, next);
          if (op === undefined) return;
          const s1 = must(reduce(withItems([base]), op));
          const s2 = must(reduce(s1, invert(op, metaOf(ctx))));
          expect(strip(s2)).toEqual(strip(withItems([base])));
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('planUndo', () => {
  const base = makeItem({ id: itemId(1), title: 'A', priority: 1 });
  it('undoes a group in reverse order', () => {
    const ctx = ctxAt('2026-05-01T00:00:00Z');
    const b = new OpBuilder(ctx);
    const op1 = b.patchItem(base, { ...base, title: 'B' })!;
    const mid = must(reduce(withItems([base]), op1));
    const cur = mid.items.get(base.id)!;
    const op2 = b.patchItem(cur, { ...cur, priority: 3 })!;
    const end = must(reduceAll(withItems([base]), [op1, op2]));
    const plan = planUndo([op1, op2], end, ctxAt('2026-05-02T00:00:00Z'));
    expect(plan.conflicts).toEqual([]);
    const back = must(reduceAll(end, plan.ops));
    expect(back.items.get(base.id)).toMatchObject({ title: 'A', priority: 1 });
  });

  it('reports a conflict when the same field changed afterwards, not other fields', () => {
    const ctx = ctxAt('2026-05-01T00:00:00Z');
    const b = new OpBuilder(ctx);
    const op = b.patchItem(base, { ...base, title: 'B' })!;
    const after = must(reduce(withItems([base]), op));
    const cur = after.items.get(base.id)!;
    const otherField = must(reduce(after, b.patchItem(cur, { ...cur, priority: 4 })!));
    expect(planUndo([op], otherField, ctxAt('2026-05-02T00:00:00Z')).conflicts).toEqual([]);
    const sameField = must(reduce(after, b.patchItem(cur, { ...cur, title: 'C' })!));
    const plan = planUndo([op], sameField, ctxAt('2026-05-02T00:00:00Z'));
    expect(plan.conflicts[0]).toMatchObject({ reason: 'changed', fields: ['title'] });
    expect(plan.ops).toEqual([]);
    expect(
      planUndo([op], sameField, ctxAt('2026-05-02T00:00:00Z'), { force: true }).ops,
    ).toHaveLength(1);
  });

  it('reports missing entities', () => {
    const ctx = ctxAt('2026-05-01T00:00:00Z');
    const op = new OpBuilder(ctx).patchItem(base, { ...base, title: 'B' })!;
    const plan = planUndo([op], emptyState(), ctx);
    expect(plan.conflicts[0]?.reason).toBe('missing');
  });
});

describe('planUninstall', () => {
  const inst = ext('github');
  const mount = makeDir(1, null, 'GitHub', { kind: 'mount', mountInstallationId: inst });
  const managed = makeItem({
    id: itemId(1),
    directoryId: mount.id,
    managedBy: inst,
    syncMode: 'subscription',
  });
  const mine = makeItem({ id: itemId(2), directoryId: dirId(9) });
  const ctx = ctxAt('2026-06-01T00:00:00Z');

  it('keep detaches items and turns mounts into normal directories', () => {
    const r = planUninstall({
      installationId: inst,
      choice: 'keep',
      directories: [mount],
      items: [managed, mine],
      ctx,
    });
    if (!r.ok) throw new Error('x');
    const s = must(reduceAll(withItems([managed, mine], [mount]), r.value));
    expect(s.items.get(managed.id)).toMatchObject({ syncMode: 'detached' });
    expect(s.items.get(managed.id)?.managedBy).toBeNull();
    expect(s.directories.get(mount.id)?.kind).toBe('normal');
    expect(s.directories.get(mount.id)?.mountInstallationId).toBeUndefined();
    expect(s.items.get(mine.id)?.deletedAt).toBeUndefined();
  });

  it('delete soft-deletes mounts and managed items only', () => {
    const r = planUninstall({
      installationId: inst,
      choice: 'delete',
      directories: [mount],
      items: [managed, mine],
      ctx,
    });
    if (!r.ok) throw new Error('x');
    const s = must(reduceAll(withItems([managed, mine], [mount]), r.value));
    expect(s.items.get(managed.id)?.deletedAt).toBeDefined();
    expect(s.directories.get(mount.id)?.deletedAt).toBeDefined();
    expect(s.items.get(mine.id)?.deletedAt).toBeUndefined();
  });

  it('archive needs a destination', () => {
    const r = planUninstall({
      installationId: inst,
      choice: 'archive',
      directories: [mount],
      items: [],
      ctx,
    });
    expect(r.ok).toBe(false);
  });
});
