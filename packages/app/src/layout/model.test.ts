import { describe, expect, it } from 'vitest';
import {
  bringToTop,
  defaultLayout,
  find,
  moveContainer,
  moveView,
  nudge,
  parseLayout,
  reconcile,
  type Layout,
  type ViewDef,
} from './model.js';

const DEFS: ViewDef[] = [
  { id: 'a', place: 'sidebar', container: 'explorer' },
  { id: 'b', place: 'sidebar', container: 'explorer' },
  { id: 'search', place: 'sidebar', container: 'search' },
  { id: 'details', place: 'panel', container: 'details' },
  { id: 'assistant', place: 'panel', container: 'details' },
];
const ids = (l: Layout, place: 'sidebar' | 'panel'): string[][] =>
  l[place].map((c) => [...c.views]);

describe('the layout', () => {
  it('starts with views grouped as their definitions say', () => {
    const l = defaultLayout(DEFS);
    expect(ids(l, 'sidebar')).toEqual([['a', 'b'], ['search']]);
    expect(ids(l, 'panel')).toEqual([['details', 'assistant']]);
    expect(l.sidebar[0]?.id).toBe('explorer');
  });

  it('moves a view into another container, before or after, and not onto itself', () => {
    const l = defaultLayout(DEFS);
    const into = moveView(l, 'search', { container: 'explorer', index: 1 });
    expect(ids(into, 'sidebar')).toEqual([['a', 'search', 'b']]);
    expect(moveView(l, 'b', { container: 'explorer' })).toBe(l);
    // Later in its own container: the gap it leaves is accounted for.
    expect(ids(moveView(l, 'a', { container: 'explorer', index: 2 }), 'sidebar')[0]).toEqual([
      'b',
      'a',
    ]);
    expect(ids(moveView(l, 'a', { container: 'explorer', index: 0 }), 'sidebar')[0]).toEqual([
      'a',
      'b',
    ]);
    expect(moveView(l, 'zzz', { container: 'explorer' })).toBe(l);
    expect(moveView(l, 'a', { container: 'nope' })).toBe(l);
  });

  it('makes a new container when a view is dropped in an empty spot', () => {
    const l = defaultLayout(DEFS);
    const out = moveView(l, 'b', { place: 'panel', index: 0 });
    expect(ids(out, 'panel')).toEqual([['b'], ['details', 'assistant']]);
    expect(ids(out, 'sidebar')).toEqual([['a'], ['search']]);
    const again = moveView(out, 'a', { place: 'panel' });
    // Its container was emptied and is gone, so the sidebar loses that icon.
    expect(ids(again, 'sidebar')).toEqual([['search']]);
    // A lone view keeps its container id when it is reordered.
    const single = moveView(l, 'search', { place: 'sidebar', index: 0 });
    expect(single.sidebar[0]?.id).toBe('search');
    expect(ids(single, 'sidebar')).toEqual([['search'], ['a', 'b']]);
    expect(moveView(l, 'search', { place: 'sidebar', index: 1 })).toBe(l);
  });

  it('gives a new container an id nobody else has', () => {
    let l = defaultLayout(DEFS);
    l = moveView(l, 'a', { place: 'panel' });
    l = moveView(l, 'a', { container: 'explorer' });
    l = moveView(l, 'a', { place: 'panel' });
    const all = [...l.sidebar, ...l.panel].map((c) => c.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it('moves a whole container between places and positions', () => {
    const l = defaultLayout(DEFS);
    const out = moveContainer(l, 'explorer', 'panel', 0);
    expect(ids(out, 'panel')).toEqual([
      ['a', 'b'],
      ['details', 'assistant'],
    ]);
    expect(ids(out, 'sidebar')).toEqual([['search']]);
    expect(ids(moveContainer(l, 'explorer', 'sidebar', 2), 'sidebar')).toEqual([
      ['search'],
      ['a', 'b'],
    ]);
    expect(moveContainer(l, 'explorer', 'sidebar', 0)).toBe(l);
    expect(moveContainer(l, 'nope', 'panel')).toBe(l);
  });

  it('puts a view on top and nudges it', () => {
    const l = defaultLayout(DEFS);
    expect(ids(bringToTop(l, 'b'), 'sidebar')[0]).toEqual(['b', 'a']);
    expect(bringToTop(l, 'a')).toBe(l);
    expect(bringToTop(l, 'zzz')).toBe(l);
    expect(ids(nudge(l, 'a', 1), 'sidebar')[0]).toEqual(['b', 'a']);
    expect(nudge(l, 'a', -1)).toBe(l);
    expect(nudge(l, 'zzz', 1)).toBe(l);
    expect(find(l, 'assistant')).toMatchObject({ place: 'panel', index: 1 });
    expect(find(l, 'zzz')).toBeUndefined();
  });

  it('fits a stored layout to the views that exist now', () => {
    const stored = moveView(defaultLayout(DEFS), 'search', { container: 'explorer', index: 0 });
    const now: ViewDef[] = [
      ...DEFS.filter((d) => d.id !== 'b'),
      { id: 'ext:x:one', place: 'sidebar', container: 'ext:x' },
      { id: 'ext:x:two', place: 'panel', container: 'ext:x' },
    ];
    const l = reconcile(stored, now);
    expect(ids(l, 'sidebar')).toEqual([['search', 'a'], ['ext:x:one']]);
    expect(ids(l, 'panel')).toEqual([['details', 'assistant'], ['ext:x:two']]);
    // Reading the same layout again changes nothing.
    expect(reconcile(l, now)).toEqual(l);
    // A new view joins the container that exists for it.
    const more = reconcile(l, [...now, { id: 'c', place: 'sidebar', container: 'ext:x' }]);
    expect(ids(more, 'sidebar')[1]).toEqual(['ext:x:one', 'c']);
  });

  it('reads only a sound stored layout', () => {
    const l = defaultLayout(DEFS);
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
    expect(parseLayout(null)).toBeUndefined();
    expect(parseLayout({ sidebar: [], panel: [], extra: 1 })).toBeUndefined();
    expect(parseLayout({ sidebar: [{ id: 'x', views: [] }], panel: [] })).toBeUndefined();
    expect(
      parseLayout({ sidebar: [{ id: 'x', views: ['a'] }], panel: [{ id: 'y', views: ['a'] }] }),
    ).toBeUndefined();
    expect(
      parseLayout({ sidebar: [{ id: 'x', views: ['a'] }], panel: [{ id: 'x', views: ['b'] }] }),
    ).toBeUndefined();
  });
});
