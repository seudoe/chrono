import { describe, expect, it } from 'vitest';
import type { Ranked } from './fuzzy.js';
import { activeRow, moveActive, type PickEntry, pickRows } from './model.js';

const r = (id: string, group?: string, isDisabled?: boolean): Ranked<PickEntry> => ({
  item: { id, label: id, group, isDisabled },
  score: 0,
  ranges: [],
});

const results = [r('a', 'Recent'), r('b', 'View', true), r('c', 'Item'), r('d', 'View')];

describe('pickRows', () => {
  it('groups in first-seen order with a heading row per titled group', () => {
    const m = pickRows(results, true);
    expect(m.rows.map((x) => x.key)).toEqual(['h:Recent', 'a', 'h:View', 'b', 'd', 'h:Item', 'c']);
    expect(m.groups).toEqual(['Recent', 'View', 'Item']);
    expect(m.options).toEqual([1, 3, 4, 6]);
    const positions = m.rows.flatMap((x) => (x.kind === 'option' ? [x.position] : []));
    expect(positions).toEqual([1, 2, 3, 4]);
  });

  it('keeps rank order and no headings when ungrouped', () => {
    const m = pickRows(results, false);
    expect(m.rows.map((x) => x.key)).toEqual(['a', 'b', 'c', 'd']);
    expect(m.groups).toEqual([undefined]);
  });
});

describe('active option', () => {
  const m = pickRows(results, false);

  it('starts on the first enabled option and remembers a listed one', () => {
    expect(activeRow(m, null)).toBe(0);
    expect(activeRow(m, 'c')).toBe(2);
    expect(activeRow(m, 'gone')).toBe(0);
    expect(activeRow(m, 'b')).toBe(0); // disabled
  });

  it('moves over disabled options and clamps at the ends', () => {
    expect(moveActive(m, 0, 1)).toBe(2);
    expect(moveActive(m, 2, -1)).toBe(0);
    expect(moveActive(m, 3, 5)).toBe(3);
    expect(moveActive(m, 0, -5)).toBe(0);
    expect(moveActive(m, -1, -1)).toBe(3);
  });

  it('has none when nothing is enabled', () => {
    const none = pickRows([r('x', undefined, true)], false);
    expect(activeRow(none, null)).toBe(-1);
  });
});
