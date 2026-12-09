import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { I, dirId, itemId, makeDir, makeItem } from '../../test/fixtures.js';
import {
  ancestors,
  appendSortKey,
  childrenOf,
  depthOf,
  descendants,
  isValidSortKey,
  keyBetween,
  keysBetween,
  pathOf,
  planDelete,
  planRestore,
  resolvePath,
  treeOf,
  validateCreate,
  validateMove,
  validateRename,
} from './index.js';

describe('sort keys', () => {
  it('first key and ordering', () => {
    expect(keyBetween(null, null)).toBe('a0');
    expect(keyBetween('a0', null)).toBe('a1');
    expect(keyBetween('a0', 'a1')).toBe('a0V');
    expect(keyBetween(null, 'a0')).toBe('Zz');
  });
  it('validity', () => {
    expect(isValidSortKey('a0')).toBe(true);
    expect(isValidSortKey('a0V')).toBe(true);
    expect(isValidSortKey('a00')).toBe(false);
    expect(isValidSortKey('a')).toBe(false);
    expect(isValidSortKey('!0')).toBe(false);
    expect(isValidSortKey(`A${'0'.repeat(26)}`)).toBe(false);
    expect(isValidSortKey('zzz')).toBe(false); // integer part longer than the key
  });
  it('rejects bad input', () => {
    expect(() => keyBetween('a1', 'a0')).toThrow();
    expect(() => keyBetween('bad!', null)).toThrow();
  });
  it('keysBetween is increasing', () => {
    const k = keysBetween('a0', 'a1', 20);
    expect([...k].sort()).toEqual(k);
    expect(new Set(k).size).toBe(20);
  });
  it('property: always strictly between, and valid', () => {
    fc.assert(
      fc.property(fc.array(fc.nat(30), { minLength: 1, maxLength: 60 }), (picks) => {
        const keys: string[] = [];
        for (const p of picks) {
          const i = keys.length === 0 ? 0 : p % (keys.length + 1);
          const lo = i === 0 ? null : keys[i - 1]!;
          const hi = i === keys.length ? null : keys[i]!;
          const k = keyBetween(lo, hi);
          expect(isValidSortKey(k)).toBe(true);
          if (lo !== null) expect(k > lo).toBe(true);
          if (hi !== null) expect(k < hi).toBe(true);
          keys.splice(i, 0, k);
        }
        expect([...keys].sort()).toEqual(keys);
      }),
      { numRuns: 100 },
    );
  });
  it('prepending and appending many times stays valid', () => {
    let lo = keyBetween(null, null);
    let hi = lo;
    for (let i = 0; i < 80; i++) {
      lo = keyBetween(null, lo);
      hi = keyBetween(hi, null);
      expect(isValidSortKey(lo)).toBe(true);
      expect(isValidSortKey(hi)).toBe(true);
    }
    expect(lo < hi).toBe(true);
  });
});

const tree = () =>
  treeOf([
    makeDir(1, null, 'Career'),
    makeDir(2, 1, 'Internships'),
    makeDir(3, 2, 'Google'),
    makeDir(4, null, 'Study'),
  ]);

describe('queries', () => {
  it('path, resolve, ancestors, descendants, depth', () => {
    const t = tree();
    expect(pathOf(t, dirId(3))).toBe('Career/Internships/Google');
    expect(pathOf(t, dirId(99))).toBe('');
    expect(resolvePath(t, 'career/internships')).toBe(dirId(2));
    expect(resolvePath(t, '')).toBeNull();
    expect(resolvePath(t, 'Career/Nope')).toBeUndefined();
    expect(ancestors(t, dirId(3)).map((d) => d.name)).toEqual(['Internships', 'Career']);
    expect(descendants(t, dirId(1))).toEqual([dirId(2), dirId(3)]);
    expect(depthOf(t, dirId(3))).toBe(3);
    expect(depthOf(t, null)).toBe(0);
  });
  it('children are ordered by sort key; append goes last', () => {
    const t = treeOf([
      makeDir(1, null, 'B', { sortKey: 'a1' }),
      makeDir(2, null, 'A', { sortKey: 'a0' }),
      makeDir(3, null, 'Gone', { sortKey: 'a2', deletedAt: I('2026-01-02T00:00:00Z') }),
    ]);
    expect(childrenOf(t, null).map((d) => d.name)).toEqual(['A', 'B']);
    expect(appendSortKey(t, null)).toBe('a2');
    expect(appendSortKey(t, dirId(1))).toBe('a0');
  });
  it('survives a cyclic snapshot', () => {
    const t = treeOf([makeDir(1, 2, 'A'), makeDir(2, 1, 'B')]);
    expect(depthOf(t, dirId(1))).toBe(Infinity);
    expect(ancestors(t, dirId(1))).toHaveLength(1);
  });
});

describe('validation', () => {
  it('create', () => {
    const t = tree();
    expect(validateCreate(t, { parentId: null, name: 'New' })).toEqual({
      ok: true,
      value: 'New',
    });
    const taken = validateCreate(t, { parentId: null, name: 'career' });
    expect(!taken.ok && taken.error.code).toBe('TREE_NAME_TAKEN');
    const bad = validateCreate(t, { parentId: null, name: 'a/b' });
    expect(!bad.ok && bad.error.code).toBe('TREE_NAME_INVALID');
    const missing = validateCreate(t, { parentId: dirId(99), name: 'x' });
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
  });
  it('a deleted sibling does not block its name', () => {
    const t = treeOf([makeDir(1, null, 'Old', { deletedAt: I('2026-01-02T00:00:00Z') })]);
    expect(validateCreate(t, { parentId: null, name: 'Old' }).ok).toBe(true);
  });
  it('depth limit', () => {
    const dirs = [makeDir(1, null, 'd1')];
    for (let i = 2; i <= 32; i++) dirs.push(makeDir(i, i - 1, `d${String(i)}`));
    const t = treeOf(dirs);
    const r = validateCreate(t, { parentId: dirId(32), name: 'x' });
    expect(!r.ok && r.error.code).toBe('TREE_TOO_DEEP');
    expect(validateCreate(t, { parentId: dirId(31), name: 'x' }).ok).toBe(true);
  });
  it('rename', () => {
    const t = tree();
    expect(validateRename(t, dirId(2), 'Internships').ok).toBe(true);
    const r = validateRename(t, dirId(4), 'CAREER');
    expect(!r.ok && r.error.code).toBe('TREE_NAME_TAKEN');
    expect(validateRename(t, dirId(99), 'x').ok).toBe(false);
  });
  it('move: cycles, missing, depth, name clash', () => {
    const t = tree();
    expect(validateMove(t, dirId(3), null).ok).toBe(true);
    const cyc = validateMove(t, dirId(1), dirId(3));
    expect(!cyc.ok && cyc.error.code).toBe('TREE_CYCLE');
    const self = validateMove(t, dirId(1), dirId(1));
    expect(!self.ok && self.error.code).toBe('TREE_CYCLE');
    expect(validateMove(t, dirId(1), dirId(99)).ok).toBe(false);
    expect(validateMove(t, dirId(99), null).ok).toBe(false);
    const t2 = treeOf([...t.values(), makeDir(5, 4, 'Google')]);
    const clash = validateMove(t2, dirId(3), dirId(4));
    expect(!clash.ok && clash.error.code).toBe('TREE_NAME_TAKEN');
    const deep = [makeDir(1, null, 'a1')];
    for (let i = 2; i <= 31; i++) deep.push(makeDir(i, i - 1, `a${String(i)}`));
    deep.push(makeDir(100, null, 'b1'), makeDir(101, 100, 'b2'));
    const r = validateMove(treeOf(deep), dirId(100), dirId(31));
    expect(!r.ok && r.error.code).toBe('TREE_TOO_DEEP');
  });
});

describe('delete and restore', () => {
  const items = [
    makeItem({ id: itemId(1), directoryId: dirId(3) }),
    makeItem({ id: itemId(2), directoryId: dirId(4) }),
    makeItem({ id: itemId(3), directoryId: dirId(2), deletedAt: I('2026-01-01T00:00:00Z') }),
  ];
  it('planDelete collects directories and live items', () => {
    const p = planDelete(tree(), items, dirId(1));
    expect(p.directoryIds).toEqual([dirId(1), dirId(2), dirId(3)]);
    expect(p.itemIds).toEqual([itemId(1)]);
  });
  it('planRestore restores the same cascade only', () => {
    const at = I('2026-02-01T00:00:00Z');
    const earlier = I('2026-01-01T00:00:00Z');
    const t = treeOf([
      makeDir(1, null, 'Career', { deletedAt: at }),
      makeDir(2, 1, 'Internships', { deletedAt: at }),
      makeDir(3, 2, 'Google', { deletedAt: earlier }),
    ]);
    const its = [
      makeItem({ id: itemId(1), directoryId: dirId(2), deletedAt: at }),
      makeItem({ id: itemId(2), directoryId: dirId(2), deletedAt: earlier }),
    ];
    const r = planRestore(t, its, dirId(1));
    expect(r.ok && r.value.directoryIds).toEqual([dirId(1), dirId(2)]);
    expect(r.ok && r.value.itemIds).toEqual([itemId(1)]);
    expect(r.ok && r.value.reparentToRoot).toBe(false);
  });
  it('re-parents to the root when the parent is gone, and renames on a clash', () => {
    const at = I('2026-02-01T00:00:00Z');
    const t = treeOf([
      makeDir(1, null, 'Career'),
      makeDir(2, 1, 'Old', { deletedAt: at }),
      makeDir(3, 1, 'Old'),
      makeDir(4, 2, 'Kid', { deletedAt: at }),
    ]);
    const orphan = planRestore(treeOf([makeDir(2, 1, 'X', { deletedAt: at })]), [], dirId(2));
    expect(orphan.ok && orphan.value.reparentToRoot).toBe(true);
    const clash = planRestore(treeOf([...t.values(), makeDir(5, 1, 'Old (2)')]), [], dirId(2));
    expect(clash.ok && clash.value.renameTo).toBe('Old (3)');
    const plain = planRestore(
      treeOf([...t.values()].filter((d) => d.id !== dirId(3))),
      [],
      dirId(2),
    );
    expect(plain.ok && plain.value.renameTo).toBeUndefined();
    expect(plain.ok && plain.value.directoryIds).toEqual([dirId(2), dirId(4)]);
  });
  it('planRestore rejects a directory that is not in the trash', () => {
    expect(planRestore(tree(), [], dirId(1)).ok).toBe(false);
  });
});
