import { describe, expect, it } from 'vitest';
import { SAMPLE_TREE, largeTree } from './fixtures.js';
import {
  flattenTree,
  indexTree,
  isWithin,
  rangeIds,
  type TreeDirectory,
  toggleVisibility,
  typeaheadIndex,
  visibilityStates,
} from './model.js';

const ids = (rows: ReturnType<typeof flattenTree>): string[] => rows.map((r) => r.node.id);
const work = SAMPLE_TREE[0] as TreeDirectory;

describe('flattenTree', () => {
  it('shows only roots when nothing is expanded', () => {
    expect(ids(flattenTree(SAMPLE_TREE, new Set()))).toEqual(['work', 'github', 'health']);
  });

  it('nests expanded children with level, position and parent', () => {
    const rows = flattenTree(SAMPLE_TREE, new Set(['work', 'courses']));
    expect(ids(rows)).toEqual([
      'work',
      'courses',
      'algo',
      'hw3',
      'meetings',
      'standup',
      'report',
      'github',
      'health',
    ]);
    const hw3 = rows[3];
    expect(hw3).toMatchObject({
      level: 3,
      parentId: 'courses',
      posinset: 2,
      setsize: 2,
      expanded: false,
    });
    expect(rows[0]).toMatchObject({ level: 1, posinset: 1, setsize: 3, expanded: true });
    // An expanded directory without children stays a leaf row.
    expect(flattenTree(SAMPLE_TREE, new Set(['work', 'meetings']))[2]).toMatchObject({
      expanded: true,
    });
  });

  // Timing is gated by the 10 000-row perf story (N27); this checks scale and correctness.
  it('flattens 10 000 rows', () => {
    const { roots, expanded } = largeTree(100, 99);
    const rows = flattenTree(roots, expanded);
    expect(rows).toHaveLength(10_000);
    expect(rows[9_999]).toMatchObject({ level: 2, posinset: 99, setsize: 99 });
  });
});

describe('visibility (G-Q9)', () => {
  it('is checked only when the whole directory subtree is, mixed when part of it is', () => {
    const states = visibilityStates(SAMPLE_TREE, new Set(['work', 'courses']));
    expect(states.get('work')).toBe('mixed');
    expect(states.get('courses')).toBe('checked');
    expect(states.get('meetings')).toBe('unchecked');
    expect(states.get('health')).toBe('unchecked');
    expect(
      visibilityStates(SAMPLE_TREE, new Set(['work', 'courses', 'meetings'])).get('work'),
    ).toBe('checked');
    // A child checked without its parent makes the parent mixed.
    expect(visibilityStates(SAMPLE_TREE, new Set(['meetings'])).get('work')).toBe('mixed');
  });

  it('toggles a whole subtree: mixed and unchecked check it, checked clears it', () => {
    const all = toggleVisibility(work, new Set(['courses', 'health']), 'mixed');
    expect([...all].sort()).toEqual(['courses', 'health', 'meetings', 'work']);
    const none = toggleVisibility(work, all, 'checked');
    expect([...none]).toEqual(['health']);
  });
});

describe('selection and navigation helpers', () => {
  const rows = flattenTree(SAMPLE_TREE, new Set(['work', 'health']));

  it('ranges work in both directions', () => {
    expect(rangeIds(rows, 1, 3)).toEqual(['courses', 'meetings', 'standup']);
    expect(rangeIds(rows, 3, 1)).toEqual(['courses', 'meetings', 'standup']);
  });

  it('type-ahead matches prefixes case- and accent-insensitively, cycles and wraps', () => {
    const collator = new Intl.Collator('en', { sensitivity: 'base' });
    const at = (from: number, q: string): string | undefined =>
      rows[typeaheadIndex(rows, from, q, collator)]?.node.id;
    expect(at(0, 'h')).toBe('health');
    expect(at(0, 'QU')).toBe('report');
    expect(at(rows.length - 1, 'w')).toBe('work');
    expect(at(0, 'dé')).toBe('dentist');
    expect(typeaheadIndex(rows, 0, 'zzz', collator)).toBe(-1);
  });

  it('indexes parents and detects moves into a descendant', () => {
    const { byId, parentOf } = indexTree(SAMPLE_TREE);
    expect(byId.get('hw3')?.name).toBe('Homework 3');
    expect(parentOf.get('hw3')).toBe('courses');
    expect(parentOf.get('work')).toBeNull();
    expect(isWithin('courses', 'work', parentOf)).toBe(true);
    expect(isWithin('work', 'work', parentOf)).toBe(true);
    expect(isWithin('work', 'courses', parentOf)).toBe(false);
    expect(isWithin('unknown', 'work', parentOf)).toBe(false);
  });
});
