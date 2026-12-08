import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../forms/Button.js';
import { CommandPalette, type PaletteCommand, type PaletteSearch } from './CommandPalette.js';
import type { PickEntry } from './PickSurface.js';
import { QuickPick } from './QuickPick.js';
import { longTasksDuring } from '../../test/perf.js';

const meta: Meta = { title: 'Navigation/Command palette and quick pick' };
export default meta;

const COMMANDS: readonly PaletteCommand[] = [
  { id: 'new-item', label: 'New item', category: 'Item', shortcut: 'Mod+N' },
  { id: 'toggle-week', label: 'Toggle week numbers', category: 'View' },
  {
    id: 'toggle-sidebar',
    label: 'Toggle side bar',
    category: 'View',
    shortcut: 'Mod+B',
    keywords: ['panel'],
  },
  { id: 'go-today', label: 'Go to today', category: 'Calendar', shortcut: 'T' },
  {
    id: 'sync-now',
    label: 'Sync now',
    category: 'Sync',
    isDisabled: true,
    disabledReason: 'You are offline.',
  },
];

const ITEMS: readonly PickEntry[] = [
  {
    id: 'dentist',
    label: 'Dentist',
    description: 'Health',
    detail: '15 Dec, 14:00',
    icon: 'type-event',
  },
  {
    id: 'hw3',
    label: 'Homework 3',
    description: 'Work / Courses',
    detail: 'Due 12 Dec',
    icon: 'type-deadline',
  },
  { id: 'courses', label: 'Courses', description: 'Work', icon: 'folder' },
];

interface PaletteDemoProps {
  readonly initialValue?: string;
  readonly commands?: readonly PaletteCommand[];
  readonly onRunCommand?: (id: string) => void;
  readonly onPick?: (mode: string, id: string) => void;
  readonly searchItems?: PaletteSearch;
}

function PaletteDemo({
  initialValue = '',
  commands = COMMANDS,
  onRunCommand = () => undefined,
  onPick,
  searchItems,
}: PaletteDemoProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onPress={() => {
          setOpen(true);
        }}
      >
        Open palette
      </Button>
      <CommandPalette
        isOpen={open}
        onOpenChange={setOpen}
        initialValue={initialValue}
        commands={commands}
        recentCommands={['go-today']}
        onRunCommand={onRunCommand}
        onPick={onPick}
        searchItems={searchItems}
        searchTags={(q) => [{ id: 'tag-exam', label: '#exam' }].filter((e) => e.label.includes(q))}
      />
    </>
  );
}

const delay = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    });
  });

const field = () => screen.getByRole('combobox', { name: 'Command palette' });

/** `>` commands: recent first, grouped by category, fuzzy highlights, Enter runs, focus returns. */
export const Commands: StoryObj = {
  args: { onRunCommand: fn() },
  render: (args) => (
    <PaletteDemo
      initialValue=">"
      onRunCommand={(args as { onRunCommand: (id: string) => void }).onRunCommand}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Open palette' });
    await userEvent.click(trigger);
    await waitFor(() => expect(field()).toHaveFocus());
    await expect(field()).toHaveValue('>');
    const list = screen.getByRole('listbox', { name: 'Command palette' });
    const recentGroup = within(list).getAllByRole('group')[0];
    if (!recentGroup) throw new Error('no groups rendered');
    await expect(recentGroup).toHaveAccessibleName('Recently used');
    await expect(within(recentGroup).getByRole('option', { name: /Go to today/ })).toBeVisible();
    // Disabled with a visible reason.
    await expect(within(list).getByRole('option', { name: /Sync now/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(within(list).getByText('You are offline.')).toBeVisible();

    await userEvent.type(field(), 'tgwk');
    await waitFor(() =>
      expect(within(list).getAllByRole('option')[0]).toHaveAccessibleName(/^Toggle week numbers/),
    );
    const top = within(list).getAllByRole('option')[0];
    if (!top) throw new Error('no options rendered');
    await expect(top.querySelectorAll('mark').length).toBeGreaterThan(0);
    await expect(field()).toHaveAttribute('aria-activedescendant', top.id);
    await userEvent.keyboard('{Enter}');
    await expect(
      (args as { onRunCommand: ReturnType<typeof fn> }).onRunCommand,
    ).toHaveBeenCalledWith('toggle-week');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await expect(trigger).toHaveFocus();

    // Keywords match too ("panel" → Toggle side bar).
    await userEvent.click(trigger);
    await userEvent.type(field(), 'panel');
    await waitFor(() =>
      expect(within(screen.getByRole('listbox')).getAllByRole('option')[0]).toHaveAccessibleName(
        /^Toggle side bar/,
      ),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  },
};

/** `?` lists the modes; picking one switches the prefix. */
export const HelpMode: StoryObj = {
  render: () => <PaletteDemo />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open palette' }));
    await userEvent.type(field(), '?');
    const list = await screen.findByRole('listbox');
    await expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent.replace(', ', ' ')),
    ).toEqual(['Run a command >', 'Find by tag #', 'Show these modes ?']);
    await userEvent.click(within(list).getByRole('option', { name: /Find by tag/ }));
    await expect(field()).toHaveValue('#');
    await userEvent.type(field(), 'ex');
    await waitFor(() =>
      expect(
        within(screen.getByRole('listbox')).getByRole('option', { name: /#exam/ }),
      ).toBeVisible(),
    );
    await userEvent.keyboard('{Escape}');
  },
};

/** Go-to mode is async: a loading row while searching; a newer query aborts the older request. */
export const AsyncGoTo: StoryObj = {
  args: { onPick: fn() },
  render: (args) => {
    const aborted: string[] = [];
    const search: PaletteSearch = async (q, signal) => {
      signal.addEventListener('abort', () => aborted.push(q));
      await delay(200, signal);
      if (q === 'fail') throw new Error('backend down');
      return ITEMS.filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
    };
    (globalThis as { __aborted?: string[] }).__aborted = aborted;
    return (
      <PaletteDemo
        searchItems={search}
        onPick={(args as { onPick: (m: string, id: string) => void }).onPick}
      />
    );
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open palette' }));
    await userEvent.type(field(), 'hom');
    await expect(await screen.findByText('Searching…')).toBeVisible();
    const option = await screen.findByRole('option', { name: /Homework 3/ });
    await expect(option).toHaveAccessibleName(/^Homework 3 ?, Work \/ Courses ?, Due 12 Dec$/);
    await waitFor(() => expect(screen.queryByText('Searching…')).toBeNull());
    // Typing fast cancelled the requests for the shorter queries.
    await expect((globalThis as { __aborted?: string[] }).__aborted).toEqual(
      expect.arrayContaining(['h', 'ho']),
    );
    await userEvent.keyboard('{Enter}');
    await expect((args as { onPick: ReturnType<typeof fn> }).onPick).toHaveBeenCalledWith(
      'goto',
      'hw3',
    );

    // A failing provider says so; it is not shown as "no results".
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open palette' }));
    await userEvent.type(field(), 'fail');
    await expect(await screen.findByText('Couldn’t search. Close and try again.')).toBeVisible();
    await userEvent.keyboard('{Escape}');
  },
};

/**
 * Left open, so axe audits the open palette in every theme and density: highlighted and
 * disabled rows, group headings, second lines and shortcut hints.
 */
export const OpenPalette: StoryObj = {
  render: () => <PaletteDemo initialValue=">" />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open palette' }));
    const list = await screen.findByRole('listbox', { name: 'Command palette' });
    // The name holds all visible text: label, category, reason and shortcut.
    await expect(within(list).getByRole('option', { name: /Sync now/ })).toHaveAccessibleName(
      /^Sync now ?, Sync ?, You are offline\.$/,
    );
    await expect(within(list).getByRole('option', { name: /New item/ })).toHaveAccessibleName(
      /^New item ?, Item ?, /,
    );
    await userEvent.keyboard('{ArrowDown}');
    await expect(field()).toHaveAttribute(
      'aria-activedescendant',
      within(list).getAllByRole('option')[1]?.id ?? 'missing',
    );
  },
};

const MANY: PaletteCommand[] = Array.from({ length: 10_000 }, (_, i) => ({
  id: `cmd-${String(i)}`,
  label: `${['Toggle', 'Open', 'Close', 'Show', 'Run'][i % 5] ?? ''} feature ${String(i)}`,
  category: `Group ${String(i % 40)}`,
}));

/**
 * 10 000 commands: typing stays free of long tasks. Ranking narrows the previous matches as the
 * query grows and runs on a deferred value; only the rows in view are mounted.
 */
export const TenThousandCommands: StoryObj = {
  tags: ['perf'],
  render: () => <PaletteDemo initialValue=">" commands={MANY} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open palette' }));
    const list = await screen.findByRole('listbox');
    await expect(within(list).getAllByRole('option').length).toBeLessThan(60);
    const longTasks = await longTasksDuring(async () => {
      await userEvent.type(field(), 'shw ftr 98');
      await waitFor(() =>
        expect(within(list).getAllByRole('option')[0]).toHaveAccessibleName(/^Show feature 98\b/),
      );
    });
    await expect(longTasks).toEqual([]);
  },
};

const DIRECTORIES: readonly PickEntry[] = [
  { id: 'work', label: 'Work', icon: 'folder' },
  { id: 'courses', label: 'Courses', description: 'Work', icon: 'folder' },
  { id: 'health', label: 'Health', icon: 'folder' },
  {
    id: 'github',
    label: 'GitHub',
    icon: 'folder',
    isDisabled: true,
    disabledReason: 'Read-only: managed by GitHub.',
  },
];

function MoveToDemo({ onPick }: { readonly onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onPress={() => {
          setOpen(true);
        }}
      >
        Move to…
      </Button>
      <QuickPick
        isOpen={open}
        onOpenChange={setOpen}
        title="Move 2 items to…"
        placeholder="Directory"
        entries={DIRECTORIES}
        onPick={onPick}
      />
    </>
  );
}

/** Single pick ("Move to…", the keyboard path for drag and drop): filter, Enter picks, closes. */
export const QuickPickSingle: StoryObj = {
  args: { onPick: fn() },
  render: (args) => <MoveToDemo onPick={(args as { onPick: (id: string) => void }).onPick} />,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Move to…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move 2 items to…' });
    await expect(within(dialog).getByText('Read-only: managed by GitHub.')).toBeVisible();
    await userEvent.type(within(dialog).getByRole('combobox'), 'crs');
    await waitFor(() => expect(within(dialog).getAllByRole('option')).toHaveLength(1));
    await userEvent.keyboard('{Enter}');
    await expect((args as { onPick: ReturnType<typeof fn> }).onPick).toHaveBeenCalledWith(
      'courses',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  },
};

function TagsDemo({ onPick }: { readonly onPick: (ids: readonly string[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onPress={() => {
          setOpen(true);
        }}
      >
        Choose tags
      </Button>
      <QuickPick
        isOpen={open}
        onOpenChange={setOpen}
        title="Tags"
        selectionMode="multiple"
        defaultSelected={['exam']}
        entries={[
          { id: 'exam', label: 'exam' },
          { id: 'urgent', label: 'urgent' },
          { id: 'family', label: 'family' },
        ]}
        onPick={onPick}
      />
    </>
  );
}

/** Multiple pick: Enter toggles, the count is announced, Ctrl/⌘+Enter (or OK) confirms. */
export const QuickPickMultiple: StoryObj = {
  args: { onPick: fn() },
  render: (args) => (
    <TagsDemo onPick={(args as { onPick: (ids: readonly string[]) => void }).onPick} />
  ),
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Choose tags' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tags' });
    await expect(within(dialog).getByRole('option', { name: 'exam' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(within(dialog).getByText('1 selected')).toBeVisible();
    await userEvent.type(within(dialog).getByRole('combobox'), 'urg');
    await userEvent.keyboard('{Enter}');
    await expect(within(dialog).getByText('2 selected')).toBeVisible();
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await expect((args as { onPick: ReturnType<typeof fn> }).onPick).toHaveBeenCalledWith([
      'exam',
      'urgent',
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  },
};
