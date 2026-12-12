import { describe, expect, it } from 'vitest';
import { closeTab, IDLE_MS, keepLoaded, openTab, togglePin, type Tab } from './tabs.js';

const tabs = (...names: string[]): Tab[] => names.map((page) => ({ page, pinned: false }));
const pages = (list: readonly Tab[]): string[] =>
  list.map((t) => (t.pinned ? `*${t.page}` : t.page));

describe('main view tabs', () => {
  it('opens a page once, and never the calendar', () => {
    const one = openTab([], 'settings');
    expect(pages(one)).toEqual(['settings']);
    expect(openTab(one, 'settings')).toBe(one);
    expect(openTab(one, 'calendar')).toBe(one);
  });

  it('shows the neighbour of a closed tab', () => {
    const list = tabs('a', 'b', 'c');
    expect(closeTab(list, 'b', 'b').active).toBe('c');
    expect(closeTab(list, 'c', 'c').active).toBe('b');
    expect(closeTab(tabs('a'), 'a', 'a').active).toBe('calendar');
    expect(closeTab(list, 'a', 'c').active).toBe('a');
    expect(closeTab(list, 'a', 'x').tabs).toBe(list);
  });

  it('keeps pinned tabs in front', () => {
    const one = togglePin(tabs('a', 'b', 'c'), 'c');
    expect(pages(one)).toEqual(['*c', 'a', 'b']);
    const two = togglePin(one, 'b');
    expect(pages(two)).toEqual(['*c', '*b', 'a']);
    expect(pages(togglePin(two, 'c'))).toEqual(['*b', 'c', 'a']);
    expect(togglePin(two, 'x')).toBe(two);
  });

  it('keeps loaded tabs in the order they were loaded when they are pinned or moved', () => {
    const loaded = keepLoaded({}, tabs('a', 'b'), 'a', 0);
    const both = keepLoaded(loaded, tabs('a', 'b'), 'b', 1, 'a');
    const moved = togglePin(tabs('a', 'b'), 'b');
    expect(Object.keys(keepLoaded(both, moved, 'b', 2))).toEqual(['a', 'b']);
  });

  it('unloads an unpinned tab nobody has looked at, but never a pinned one', () => {
    const list: Tab[] = [{ page: 'p', pinned: true }, ...tabs('a', 'b', 'c')];
    // Pinned tabs load without being opened; the rest wait until they are.
    const start = keepLoaded({}, list, 'a', 0);
    expect(Object.keys(start)).toEqual(['p', 'a']);
    // Leaving `a` starts its ten minutes.
    const moved = keepLoaded(start, list, 'b', 1000, 'a');
    expect(Object.keys(moved)).toEqual(['p', 'a', 'b']);
    expect(Object.keys(keepLoaded(moved, list, 'b', 999 + IDLE_MS))).toEqual(['p', 'a', 'b']);
    expect(Object.keys(keepLoaded(moved, list, 'b', 1000 + IDLE_MS))).toEqual(['p', 'b']);
  });
});
