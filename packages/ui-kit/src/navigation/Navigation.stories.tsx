import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { Breadcrumbs, type Crumb } from './Breadcrumbs.js';
import { Tabs, type TabSpec } from './Tabs.js';

const meta: Meta = { title: 'Navigation/Tabs and breadcrumbs' };
export default meta;

const TABS: readonly TabSpec[] = [
  { id: 'details', label: 'Details', icon: 'info', content: <p>Details of the item.</p> },
  { id: 'problems', label: 'Problems', badge: 3, content: <p>Three problems.</p> },
  { id: 'history', label: 'History', isDisabled: true, content: <p>History.</p> },
  { id: 'notes', label: 'Notes', content: <p>Notes.</p> },
];

/** Automatic activation: arrows select, disabled tabs are skipped, Tab moves to the panel. */
export const TabsKeyboard: StoryObj = {
  args: { onSelectionChange: fn() },
  render: (args) => (
    <Tabs
      label="Item"
      tabs={TABS}
      onSelectionChange={(args as { onSelectionChange: (id: string) => void }).onSelectionChange}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const details = canvas.getByRole('tab', { name: 'Details' });
    // The badge count is part of the name; the visible number alone is hidden.
    await expect(canvas.getByRole('tab', { name: /^Problems ?, 3 items$/ })).toBeVisible();
    await userEvent.click(details);
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: /^Problems/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: 'Notes' })).toHaveFocus();
    await expect(canvas.getByRole('tab', { name: 'History' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.keyboard('{Home}');
    await expect(details).toHaveAttribute('aria-selected', 'true');
    await userEvent.tab();
    await expect(canvas.getByRole('tabpanel')).toHaveFocus();
    await expect(canvas.getByRole('tabpanel')).toHaveTextContent('Details of the item.');
  },
};

/** Manual activation (panels that load): arrows move focus only; Enter or Space selects. */
export const TabsManual: StoryObj = {
  render: () => <Tabs label="Item" tabs={TABS} activation="manual" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('tab', { name: 'Details' }));
    await userEvent.keyboard('{ArrowRight}');
    const problems = canvas.getByRole('tab', { name: /^Problems/ });
    await expect(problems).toHaveFocus();
    await expect(problems).toHaveAttribute('aria-selected', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(problems).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByRole('tabpanel')).toHaveTextContent('Three problems.');
  },
};

/** Vertical: ↑/↓ move, the selected tab has a side bar. */
export const TabsVertical: StoryObj = {
  render: () => (
    <div style={{ blockSize: '12rem', display: 'flex' }}>
      <Tabs label="Settings" tabs={TABS} orientation="vertical" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    await userEvent.click(canvas.getByRole('tab', { name: 'Details' }));
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('tab', { name: /^Problems/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
};

const PATH: readonly Crumb[] = [
  { id: 'work', label: 'Work', icon: 'folder' },
  { id: 'courses', label: 'Courses', icon: 'folder' },
  { id: 'hw3', label: 'Homework 3' },
];

/** Each directory is a link; the current entry is marked, not a link. */
export const BreadcrumbsPath: StoryObj = {
  args: { onAction: fn() },
  render: (args) => (
    <Breadcrumbs
      label="Location"
      items={PATH}
      onAction={(args as { onAction: (id: string) => void }).onAction}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Location' });
    await expect(within(nav).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(within(nav).getByRole('link', { name: 'Courses' }));
    await expect((args as { onAction: ReturnType<typeof fn> }).onAction).toHaveBeenCalledWith(
      'courses',
    );
    await expect(within(nav).getByText('Homework 3')).toHaveAttribute('aria-current', 'page');
    await expect(within(nav).queryByRole('link', { name: 'Homework 3' })).toBeNull();
  },
};

const DEEP: readonly Crumb[] = [
  { id: 'root', label: 'All calendars', icon: 'folder' },
  { id: 'work', label: 'Work', icon: 'folder' },
  { id: 'teaching', label: 'Teaching', icon: 'folder' },
  { id: 'courses', label: 'Courses', icon: 'folder' },
  { id: 'cs101', label: 'CS 101', icon: 'folder' },
  { id: 'lecture', label: 'Lecture 12' },
];

/** A long path folds its middle into a menu, reachable by keyboard. */
export const BreadcrumbsFolded: StoryObj = {
  args: { onAction: fn() },
  render: (args) => (
    <Breadcrumbs
      label="Location"
      items={DEEP}
      onAction={(args as { onAction: (id: string) => void }).onAction}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Location' });
    await expect(within(nav).getByRole('link', { name: 'All calendars' })).toBeVisible();
    await expect(within(nav).queryByRole('link', { name: 'Teaching' })).toBeNull();
    const more = within(nav).getByRole('button', { name: '3 more folders' });
    more.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    await expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Work', 'Teaching', 'Courses']);
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Teaching' }));
    await expect((args as { onAction: ReturnType<typeof fn> }).onAction).toHaveBeenCalledWith(
      'teaching',
    );
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  },
};
