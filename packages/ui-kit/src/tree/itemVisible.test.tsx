import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hiddenItemIds,
  toggleItem,
  visibilityStates,
  type TreeDirectory,
  type TreeItem,
  type TreeRow,
} from './model.js';
import { TreeRowView, type TreeRowHandlers } from './TreeRow.js';
import { Tree } from './Tree.js';

// jsdom has no layout, so every row is "on screen".
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 24,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, start: index * 24 })),
    scrollToIndex: () => undefined,
    measure: () => undefined,
  }),
}));

afterEach(cleanup);

function draw(item: Partial<TreeItem>, visibility: 'checked' | 'unchecked') {
  const toggleVisible = vi.fn();
  const row: TreeRow = {
    node: { kind: 'item', id: 'a', name: 'Round', type: 'event', ...item },
    level: 1,
    parentId: null,
    posinset: 1,
    setsize: 1,
    expanded: false,
  };
  const { container } = render(
    <TreeRowView
      row={row}
      index={0}
      start={0}
      height={24}
      isFocusStop
      isSelected={false}
      isDropTarget={false}
      visibility={visibility}
      rename={null}
      color={undefined}
      draggable={false}
      rowActions={undefined}
      t={(key: string) => key}
      handlers={{ current: { toggleVisible } as unknown as TreeRowHandlers }}
    />,
  );
  return { container, toggleVisible, row };
}

describe('an event row', () => {
  for (const state of ['checked', 'unchecked'] as const) {
    it(`has a box that is ${state} and reports a press`, () => {
      const { container, toggleVisible, row } = draw({ visible: state === 'checked' }, state);
      const box = container.querySelector(`[data-state="${state}"]`);
      if (box === null) throw new Error('No checkbox was drawn.');
      fireEvent.click(box);
      expect(toggleVisible).toHaveBeenCalledExactlyOnceWith(row);
    });
  }

  it('shows the logo of the extension that made it', () => {
    const { container } = draw(
      { managedBy: 'Contests', logo: 'data:image/png;base64,AA' },
      'checked',
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AA');
  });

  it('shows a puzzle piece when the extension has no logo', () => {
    const { container } = draw({ managedBy: 'Contests' }, 'checked');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll('svg').length).toBeGreaterThan(1);
  });
});

describe('the tree', () => {
  it('checks and unchecks an event with Space', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    try {
      for (const visible of [true, false]) {
        const change = vi.fn();
        const { container } = render(
          <Tree
            label="Directories"
            roots={[{ kind: 'item', id: 'a', name: 'Round', type: 'event', visible }]}
            expanded={new Set()}
            onExpandedChange={vi.fn()}
            selected={new Set()}
            onSelectionChange={vi.fn()}
            checked={new Set()}
            onCheckedChange={vi.fn()}
            onItemsVisibleChange={change}
          />,
        );
        const row = await waitFor(() => {
          const found = container.querySelector('[data-row-id="a"]');
          if (found === null) throw new Error(container.innerHTML);
          return found;
        });
        expect(row.getAttribute('aria-checked')).toBe(String(visible));
        fireEvent.focus(row);
        fireEvent.keyDown(row, { key: ' ' });
        expect(change).toHaveBeenCalledExactlyOnceWith(['a'], !visible);
        cleanup();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a directory and the events in it', () => {
  const event = (id: string, visible: boolean): TreeItem => ({
    kind: 'item',
    id,
    name: id,
    type: 'event',
    visible,
  });
  const dir: TreeDirectory = {
    kind: 'directory',
    id: 'cps',
    name: 'CPs',
    children: [
      event('shown', true),
      event('hidden', false),
      { kind: 'directory', id: 'sub', name: 'Sub', children: [event('deep', false)] },
    ],
  };
  const all = new Set(['cps', 'sub']);

  it('is only checked when everything inside is shown', () => {
    expect(visibilityStates([dir], all).get('cps')).toBe('mixed');
    expect(visibilityStates([dir], new Set()).get('cps')).toBe('unchecked');
    const full = { ...dir, children: [event('shown', true)] };
    expect(visibilityStates([full], all).get('cps')).toBe('checked');
    expect(hiddenItemIds(dir).sort()).toEqual(['deep', 'hidden']);
  });

  it('takes its box from its subfolders when it holds nothing else', () => {
    const folder = (id: string): TreeDirectory => ({
      kind: 'directory',
      id,
      name: id,
      children: [event(`${id}-event`, true)],
    });
    const parent: TreeDirectory = {
      kind: 'directory',
      id: 'all',
      name: 'All',
      children: [folder('a'), folder('b')],
    };
    const state = (...ids: string[]) => visibilityStates([parent], new Set(ids)).get('all');
    expect(state('all')).toBe('unchecked');
    expect(state('all', 'a')).toBe('mixed');
    expect(state('a', 'b')).toBe('checked');
  });

  it('shows one event of an unchecked directory on its own', () => {
    const [shown, hidden] = dir.children as [TreeItem, TreeItem];
    expect(toggleItem(hidden, dir, new Set())).toEqual({
      check: 'cps',
      show: ['hidden'],
      hide: ['shown'],
    });
    expect(toggleItem(shown, dir, new Set())).toEqual({ check: 'cps', show: [], hide: [] });
    expect(toggleItem(shown, dir, all)).toEqual({ show: [], hide: ['shown'] });
    expect(toggleItem(hidden, undefined, all)).toEqual({ show: ['hidden'], hide: [] });
  });
});
