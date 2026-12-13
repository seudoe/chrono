import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import type { MenuEntry } from '../menus/Menu.js';
import { largeTree, SAMPLE_TREE } from './fixtures.js';
import type { TreeNode } from './model.js';
import { Tree } from './Tree.js';
import { longTasksDuring } from '../../test/perf.js';

const meta: Meta = { title: 'Navigation/Tree' };
export default meta;

interface DemoProps {
  readonly roots?: readonly TreeNode[];
  readonly initialExpanded?: readonly string[];
  readonly onMove?: (ids: readonly string[], target: string | null) => void;
  readonly onMenuAction?: (action: string, ids: readonly string[]) => void;
  readonly onAction?: (id: string) => void;
  readonly height?: string;
}

function TreeDemo({
  roots = SAMPLE_TREE,
  initialExpanded = [],
  onMove,
  onMenuAction,
  onAction,
  height = '22rem',
}: DemoProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set(initialExpanded));
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set(['health']));
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const renamed = (nodes: readonly TreeNode[]): TreeNode[] =>
    nodes.map((n) => {
      const name = names.get(n.id) ?? n.name;
      return n.kind === 'directory'
        ? { ...n, name, children: renamed(n.children) }
        : { ...n, name };
    });
  const menu = (ids: readonly string[]): MenuEntry[] => [
    { id: 'open', label: 'Open', shortcut: 'Enter' },
    { id: 'rename', label: 'Rename', shortcut: 'F2', isDisabled: ids.length !== 1 },
    { id: 'move-to', label: 'Move to…' },
  ];
  return (
    <div
      style={{ blockSize: height, inlineSize: '22rem', border: '1px solid var(--divider-subtle)' }}
    >
      <Tree
        label="Directories"
        roots={names.size > 0 ? renamed(roots) : roots}
        expanded={expanded}
        onExpandedChange={setExpanded}
        selected={selected}
        onSelectionChange={setSelected}
        checked={checked}
        onCheckedChange={setChecked}
        onAction={onAction}
        onRename={(id, name) => {
          if (name === '') return 'Enter a name.';
          if (name.includes('/')) return 'Names can’t contain “/”.';
          setNames(new Map(names).set(id, name));
          return null;
        }}
        onMove={onMove}
        contextMenu={menu}
        onMenuAction={onMenuAction}
        rowActions={(node) =>
          node.kind === 'directory'
            ? [{ id: 'new', label: `New item in ${node.name}`, icon: 'plus' }]
            : []
        }
      />
      <output data-testid="selected">{[...selected].join(',')}</output>
    </div>
  );
}

const row = (name: string | RegExp) => screen.getByRole('treeitem', { name });

/** APG tree keyboard: arrows select, → / ← expand, enter and leave, Home/End, `*`, type-ahead, Enter. */
export const Keyboard: StoryObj = {
  args: { onAction: fn() },
  render: (args) => <TreeDemo onAction={(args as { onAction: (id: string) => void }).onAction} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const tree = canvas.getByRole('tree', { name: 'Directories' });
    await expect(tree).toHaveAttribute('aria-multiselectable', 'true');
    await userEvent.tab();
    const work = row(/^Work/);
    await expect(work).toHaveFocus();
    await expect(work).toHaveAttribute('aria-expanded', 'false');
    await expect(work).toHaveAttribute('aria-level', '1');
    await expect(work).toHaveAttribute('aria-posinset', '1');
    await expect(work).toHaveAttribute('aria-setsize', '3');

    await userEvent.keyboard('{ArrowRight}');
    await expect(work).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(row(/^Courses/)).toHaveFocus());
    await expect(row(/^Courses/)).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByTestId('selected')).toHaveTextContent('courses');
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(row(/^Work/)).toHaveFocus());
    await userEvent.keyboard('{ArrowLeft}');
    await expect(row(/^Work/)).toHaveAttribute('aria-expanded', 'false');

    // `*` expands every sibling directory.
    await userEvent.keyboard('*');
    await expect(row(/^Health/)).toHaveAttribute('aria-expanded', 'true');
    await expect(row(/^GitHub/)).toHaveAttribute('aria-expanded', 'true');

    await userEvent.keyboard('{End}');
    await waitFor(() => expect(row(/Vitamins/)).toHaveFocus());
    await userEvent.keyboard('{Home}');
    await waitFor(() => expect(row(/^Work/)).toHaveFocus());

    // Type-ahead.
    await userEvent.keyboard('mo');
    await waitFor(() => expect(row(/Morning run/)).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await expect((args as { onAction: ReturnType<typeof fn> }).onAction).toHaveBeenCalledWith(
      'run',
    );
  },
};

/** Item rows carry type glyphs and every §2.7 state cue in words, not colour alone. */
export const ItemStateCues: StoryObj = {
  render: () => <TreeDemo initialExpanded={['work', 'courses', 'github', 'health']} />,
  play: async () => {
    await expect(row(/Homework 3/)).toHaveAccessibleName(
      /Deadline.*Homework 3.*Critical priority.*Overdue.*12 Dec/,
    );
    await expect(row(/Standup/)).toHaveAccessibleName(/Tentative/);
    await expect(row(/Quarterly report/)).toHaveAccessibleName(/Completed/);
    await expect(row(/Dentist/)).toHaveAccessibleName(/Cancelled/);
    await expect(row(/Morning run/)).toHaveAccessibleName(/Waiting to sync/);
    await expect(row(/Vitamins/)).toHaveAccessibleName(/Not saved/);
    await expect(row(/^GitHub/)).toHaveAccessibleName(/Managed by GitHub.*Read-only/);
    await expect(row(/^Work/)).toHaveAccessibleName(/4 items/);
  },
};

/** Visibility checkboxes (G-Q9): Space toggles a whole subtree; a partly checked subtree is mixed. */
export const Visibility: StoryObj = {
  render: () => <TreeDemo initialExpanded={['work']} />,
  play: async () => {
    await expect(row(/^Health/)).toHaveAttribute('aria-checked', 'true');
    const work = row(/^Work/);
    await expect(work).toHaveAttribute('aria-checked', 'false');
    await userEvent.tab();
    await userEvent.keyboard(' ');
    await expect(work).toHaveAttribute('aria-checked', 'true');
    await expect(row(/^Courses/)).toHaveAttribute('aria-checked', 'true');
    await expect(row(/^Meetings/)).toHaveAttribute('aria-checked', 'true');
    // Space only toggled visibility: the selection is untouched.
    await expect(work).toHaveAttribute('aria-selected', 'false');

    // Unchecking one child (pointer, on its box) makes the parent mixed.
    const box = row(/^Meetings/).querySelector('[data-state]');
    if (!(box instanceof HTMLElement)) throw new Error('checkbox not rendered');
    await userEvent.click(box);
    await expect(row(/^Meetings/)).toHaveAttribute('aria-checked', 'false');
    await expect(work).toHaveAttribute('aria-checked', 'mixed');
    // Toggling a mixed directory checks all of it.
    work.focus();
    await userEvent.keyboard(' ');
    await expect(work).toHaveAttribute('aria-checked', 'true');
  },
};

/** Shift extends, Ctrl/⌘ moves focus only, Ctrl/⌘+Space toggles, Ctrl/⌘+A selects all; clicks match. */
export const MultiSelect: StoryObj = {
  render: () => <TreeDemo initialExpanded={['work']} />,
  play: async ({ canvasElement }) => {
    const selectedIds = within(canvasElement).getByTestId('selected');
    await userEvent.click(row(/^Courses/));
    await expect(selectedIds).toHaveTextContent(/^courses$/);
    await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}');
    await expect(selectedIds).toHaveTextContent('courses,meetings,standup');
    await userEvent.keyboard('{Control>}{ArrowDown}{/Control}');
    await waitFor(() => expect(row(/Quarterly report/)).toHaveFocus());
    await expect(row(/Quarterly report/)).toHaveAttribute('aria-selected', 'false');
    await userEvent.keyboard('{Control>} {/Control}');
    await expect(row(/Quarterly report/)).toHaveAttribute('aria-selected', 'true');
    // Modifier clicks need one user-event instance holding the key down.
    const user = userEvent.setup();
    await user.keyboard('{Shift>}');
    await user.click(row(/^Health/));
    await user.keyboard('{/Shift}');
    await expect(selectedIds).toHaveTextContent('report,github,health');
    await user.keyboard('{Control>}');
    await user.click(row(/^Work/));
    await user.keyboard('{/Control}');
    await expect(row(/^Work/)).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Control>}a{/Control}');
    await expect(selectedIds).toHaveTextContent(
      'work,courses,meetings,standup,report,github,health',
    );
  },
};

/** F2 renames inline; refused names show the reason; Esc cancels; focus returns to the row. */
export const InlineRename: StoryObj = {
  render: () => <TreeDemo />,
  play: async () => {
    await userEvent.click(row(/^Health/));
    await userEvent.keyboard('{F2}');
    const input = screen.getByRole('textbox', { name: 'New name' });
    await expect(input).toHaveFocus();
    await expect(input).toHaveValue('Health');
    await userEvent.keyboard('{Control>}a{/Control}{Backspace}{Enter}');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription('Enter a name.');
    await expect(screen.getByRole('alert')).toHaveTextContent('Enter a name.');
    await userEvent.type(input, 'Wellbeing');
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(row(/^Wellbeing/)).toHaveFocus());

    await userEvent.keyboard('{F2}');
    await userEvent.keyboard('Other{Escape}');
    await waitFor(() => expect(row(/^Wellbeing/)).toHaveFocus());
  },
};

/** Shift+F10 opens the context menu for the selection; "Move to…" is the keyboard path for moving. */
export const ContextMenuMoveTo: StoryObj = {
  args: { onMenuAction: fn() },
  render: (args) => (
    <TreeDemo
      initialExpanded={['work']}
      onMenuAction={
        (args as { onMenuAction: (a: string, ids: readonly string[]) => void }).onMenuAction
      }
    />
  ),
  play: async ({ args }) => {
    await userEvent.click(row(/Standup/));
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    const menu = await screen.findByRole('menu', { name: 'Directories' });
    await expect(within(menu).getByRole('menuitem', { name: /Rename/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Move to…' }));
    await expect(
      (args as { onMenuAction: ReturnType<typeof fn> }).onMenuAction,
    ).toHaveBeenCalledWith('move-to', ['standup', 'report']);
  },
};

/** Drag rows onto a directory (or onto an item, meaning its directory); read-only targets and moving into itself are refused. */
export const DragAndDrop: StoryObj = {
  args: { onMove: fn() },
  render: (args) => (
    <TreeDemo
      initialExpanded={['work', 'health']}
      onMove={(args as { onMove: (ids: readonly string[], t: string | null) => void }).onMove}
    />
  ),
  play: async ({ args }) => {
    const onMove = (args as { onMove: ReturnType<typeof fn> }).onMove;
    const drag = async (from: HTMLElement, to: HTMLElement) => {
      const dataTransfer = new DataTransfer();
      await fireEvent.dragStart(from, { dataTransfer });
      await fireEvent.dragOver(to, { dataTransfer });
      await fireEvent.drop(to, { dataTransfer });
      await fireEvent.dragEnd(from, { dataTransfer });
    };
    await drag(row(/Dentist/), row(/^Courses/));
    await expect(onMove).toHaveBeenLastCalledWith(['dentist'], 'courses');
    await drag(row(/Morning run/), row(/Standup/));
    await expect(onMove).toHaveBeenLastCalledWith(['run'], 'work');
    // Refused: into a read-only directory, and a directory into its own descendant.
    onMove.mockClear();
    await drag(row(/Vitamins/), row(/^GitHub/));
    await drag(row(/^Work/), row(/^Courses/));
    // Already at the top level: nothing to move out of.
    await drag(row(/^Work/), screen.getByRole('tree'));
    await expect(onMove).not.toHaveBeenCalled();
    // Out of its directory: onto the empty space below the rows.
    await drag(row(/Dentist/), screen.getByRole('tree'));
    await expect(onMove).toHaveBeenLastCalledWith(['dentist'], null);
  },
};

const LARGE = largeTree(100, 99);

/** 10 000 visible rows: only a window is in the DOM, and scrolling end to end has no long tasks. */
export const TenThousandRows: StoryObj = {
  tags: ['perf'],
  render: () => (
    <TreeDemo roots={LARGE.roots} initialExpanded={[...LARGE.expanded]} height="30rem" />
  ),
  play: async ({ canvasElement }) => {
    const tree = within(canvasElement).getByRole('tree');
    const rendered = within(tree).getAllByRole('treeitem').length;
    await expect(rendered).toBeLessThan(80);

    const longTasks = await longTasksDuring(async () => {
      for (let y = 0; y <= tree.scrollHeight; y += tree.clientHeight) {
        tree.scrollTop = y;
        await new Promise((r) => requestAnimationFrame(r));
      }
    });
    await expect(longTasks).toEqual([]);
    await waitFor(() =>
      expect(
        within(tree).getByRole('treeitem', { name: /Item 99 of directory 100/ }),
      ).toBeVisible(),
    );
    // Keyboard from the bottom: End then Home keep a focused row mounted.
    within(tree)
      .getByRole('treeitem', { name: /Item 99 of directory 100/ })
      .focus();
    await userEvent.keyboard('{Home}');
    await waitFor(() =>
      expect(within(tree).getByRole('treeitem', { name: /^Directory 1\b/ })).toHaveFocus(),
    );
  },
};

/** A directory is named in place before it exists, and "Rename" in the menu opens the same field. */
function NamingDemo({ onCommit, onCancel }: { onCommit: () => void; onCancel: () => void }) {
  const [creating, setCreating] = useState<string | null | undefined>(undefined);
  const [made, setMade] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  return (
    <div style={{ blockSize: '22rem', inlineSize: '22rem' }}>
      <button
        type="button"
        onClick={() => {
          setCreating(null);
        }}
      >
        New directory
      </button>
      <Tree
        label="Directories"
        roots={SAMPLE_TREE}
        expanded={new Set()}
        onExpandedChange={fn()}
        selected={selected}
        onSelectionChange={setSelected}
        checked={new Set()}
        onCheckedChange={fn()}
        onRename={() => null}
        contextMenu={() => [{ id: 'rename', label: 'Rename' }]}
        creating={
          creating === undefined
            ? undefined
            : {
                parentId: creating,
                onCommit: (name) => {
                  if (name === 'Work') return 'Already there.';
                  setMade(name);
                  setCreating(undefined);
                  onCommit();
                  return null;
                },
                onCancel: () => {
                  setCreating(undefined);
                  onCancel();
                },
              }
        }
      />
      <output data-testid="made">{made}</output>
    </div>
  );
}

export const Naming: StoryObj = {
  args: { onCommit: fn(), onCancel: fn() },
  render: (args) => <NamingDemo {...(args as { onCommit: () => void; onCancel: () => void })} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const start = canvas.getByRole('button', { name: 'New directory' });
    const field = () => canvas.getByRole('textbox');

    await userEvent.click(start);
    await userEvent.type(field(), 'Work{Enter}');
    await expect(canvas.getByRole('alert')).toHaveTextContent('Already there.');
    await userEvent.type(field(), '{Escape}');
    await expect((args as { onCancel: () => void }).onCancel).toHaveBeenCalledTimes(1);
    await expect(canvas.queryByRole('textbox')).toBeNull();

    await userEvent.click(start);
    await userEvent.type(field(), 'Trips{Enter}');
    await expect(canvas.getByTestId('made')).toHaveTextContent('Trips');

    await fireEvent.contextMenu(row(/^Work/));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    await waitFor(() => expect(field()).toHaveValue('Work'));
    await userEvent.type(field(), '{Escape}');

    // A click below the rows selects nothing.
    await userEvent.click(row(/^Work/));
    await fireEvent.click(canvas.getByRole('tree'));
    await expect(row(/^Work/)).toHaveAttribute('aria-selected', 'false');
  },
};
