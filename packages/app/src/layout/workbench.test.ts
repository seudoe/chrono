import { describe, expect, it } from 'vitest';
import { type Layout } from './model.js';
import { decide, type Stored } from './sync.js';
import {
  applyChoice,
  applyDrop,
  dropBefore,
  moveChoices,
  nudgeContainer,
  reveal,
  settle,
} from './workbench.js';

const layout: Layout = {
  sidebar: [
    { id: 'a', views: ['a1', 'a2', 'a3'] },
    { id: 'b', views: ['b1'] },
  ],
  panel: [{ id: 'p', views: ['p1'] }],
};

describe('dropping', () => {
  it('a view dropped on a container joins it; on the empty part it gets its own', () => {
    const joined = applyDrop(layout, { kind: 'view', id: 'p1' }, 'sidebar', { container: 'b' });
    expect(joined.sidebar[1]?.views).toEqual(['b1', 'p1']);
    expect(joined.panel).toEqual([]);
    const alone = applyDrop(layout, { kind: 'view', id: 'a2' }, 'panel', { index: 1 });
    expect(alone.panel.map((c) => c.views)).toEqual([['p1'], ['a2']]);
    expect(alone.sidebar[0]?.views).toEqual(['a1', 'a3']);
  });

  it('a container moves between places and takes a position', () => {
    const moved = applyDrop(layout, { kind: 'container', id: 'b' }, 'panel', { index: 0 });
    expect(moved.panel.map((c) => c.id)).toEqual(['b', 'p']);
    expect(moved.sidebar.map((c) => c.id)).toEqual(['a']);
  });

  it('a whole tab dropped into another brings its views along', () => {
    const joined = applyDrop(layout, { kind: 'container', id: 'a' }, 'panel', { container: 'p' });
    expect(joined.sidebar.map((c) => c.id)).toEqual(['b']);
    expect(joined.panel).toEqual([{ id: 'p', views: ['p1', 'a1', 'a2', 'a3'] }]);
    expect(applyDrop(layout, { kind: 'container', id: 'p' }, 'panel', { container: 'p' })).toBe(
      layout,
    );
  });

  it('a view dropped on a view header lands before it', () => {
    const next = dropBefore(layout, 'b1', 'a2');
    expect(next.sidebar[0]?.views).toEqual(['a1', 'b1', 'a2', 'a3']);
    expect(dropBefore(layout, 'a1', 'a1')).toBe(layout);
    expect(dropBefore(layout, 'a1', 'nope')).toBe(layout);
  });

  it('containers move one step with the keyboard', () => {
    expect(nudgeContainer(layout, 'a', 1).sidebar.map((c) => c.id)).toEqual(['b', 'a']);
    expect(nudgeContainer(layout, 'b', -1).sidebar.map((c) => c.id)).toEqual(['b', 'a']);
    expect(nudgeContainer(layout, 'a', -1)).toBe(layout);
    expect(nudgeContainer(layout, 'b', 1)).toBe(layout);
    expect(nudgeContainer(layout, 'zzz', 1)).toBe(layout);
  });
});

describe('what is open', () => {
  it('falls back to the first container, keeps settings, and empties with the place', () => {
    expect(settle(layout, { sidebar: 'gone', panel: null })).toEqual({ sidebar: 'a', panel: 'p' });
    const same = { sidebar: 'b', panel: 'p' };
    expect(settle(layout, same)).toBe(same);
    expect(settle(layout, { sidebar: 'settings', panel: 'p' }).sidebar).toBe('settings');
    expect(settle({ sidebar: [], panel: [] }, same)).toEqual({ sidebar: null, panel: null });
  });

  it('reveals the container of a view, in its own place', () => {
    expect(reveal(layout, { sidebar: 'a', panel: null }, 'p1')).toEqual({
      open: { sidebar: 'a', panel: 'p' },
      place: 'panel',
    });
    expect(reveal(layout, { sidebar: 'a', panel: null }, 'nope')).toBeUndefined();
  });
});

describe('Move to…', () => {
  it('offers both places and every other container', () => {
    expect(moveChoices(layout, 'a1').map((c) => c.id)).toEqual([
      'side',
      'panel',
      'join:b',
      'join:p',
    ]);
    expect(moveChoices(layout, 'b1').map((c) => c.id)).toEqual([
      'side',
      'panel',
      'join:a',
      'join:p',
    ]);
  });

  it('applies a choice', () => {
    const [, panel, joinB] = moveChoices(layout, 'a1');
    expect(applyChoice(layout, 'a1', panel!).panel.map((c) => c.views)).toEqual([['p1'], ['a1']]);
    expect(applyChoice(layout, 'a1', joinB!).sidebar[1]?.views).toEqual(['b1', 'a1']);
  });
});

describe('which copy wins', () => {
  const mine: Stored = { layout, rev: 3, dirty: false };
  const theirs = { sidebar: [{ id: 'z', views: ['z1'] }], panel: [] };

  it('uses the local copy when offline or signed out', () => {
    expect(decide(mine, undefined)).toEqual({ layout, rev: 3, dirty: false, push: false });
    expect(decide(undefined, undefined).layout).toBeUndefined();
  });

  it('sends unsent changes first, even when the account is newer', () => {
    const d = decide({ ...mine, dirty: true }, { rev: 9, layout: theirs });
    expect(d).toMatchObject({ layout, rev: 3, dirty: true, push: true });
  });

  it('takes a newer account copy, and keeps the local one when it is as new', () => {
    expect(decide(mine, { rev: 4, layout: theirs })).toEqual({
      layout: theirs,
      rev: 4,
      dirty: false,
      push: false,
    });
    expect(decide(undefined, { rev: 1, layout: theirs }).layout).toEqual(theirs);
    expect(decide(mine, { rev: 3, layout: theirs }).layout).toBe(layout);
  });

  it('uploads when the account has none, and ignores a damaged copy', () => {
    expect(decide(mine, { rev: 0, layout: null }).push).toBe(true);
    expect(decide(undefined, { rev: 0, layout: null }).push).toBe(false);
    const damaged = decide(mine, { rev: 8, layout: { sidebar: 'x' } });
    expect(damaged).toMatchObject({ layout, rev: 3, push: false });
  });
});
