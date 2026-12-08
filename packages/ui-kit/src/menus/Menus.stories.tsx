import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { useContextMenu } from './ContextMenu.js';
import { type MenuEntry, MenuButton } from './Menu.js';

const meta: Meta = { title: 'Navigation/Menus' };
export default meta;

function entries(view: string, setView: (v: string) => void): MenuEntry[] {
  return [
    { id: 'new-item', label: 'New item', icon: 'plus', shortcut: 'Mod+N' },
    { id: 'rename', label: 'Rename', icon: 'pencil', shortcut: 'F2' },
    {
      id: 'delete',
      label: 'Delete',
      icon: 'trash',
      isDisabled: true,
      disabledReason: 'This directory belongs to an extension.',
    },
    { kind: 'separator', id: 's1' },
    {
      id: 'move-to',
      label: 'Move to',
      children: [
        { id: 'move:work', label: 'Work' },
        { id: 'move:study', label: 'Study' },
      ],
    },
    {
      kind: 'section',
      id: 'view',
      title: 'View',
      selectionMode: 'single',
      selectedKeys: [view],
      onSelectionChange: ([key]) => {
        if (key !== undefined) setView(key);
      },
      items: [
        { id: 'week', label: 'Week' },
        { id: 'month', label: 'Month' },
      ],
    },
  ];
}

function MenuDemo({ onAction }: { readonly onAction: (id: string) => void }) {
  const [view, setView] = useState('week');
  return (
    <>
      <MenuButton label="More actions" entries={entries(view, setView)} onAction={onAction} />
      <p>View: {view}</p>
    </>
  );
}

/**
 * Arrows move, type-ahead jumps, → opens a submenu and ← closes it, checkable items show a check
 * mark, a disabled item says why in visible text, Esc returns focus to the trigger.
 */
export const MenuWithSubmenu: StoryObj = {
  args: { onAction: fn() },
  render: (args) => <MenuDemo onAction={(args as { onAction: (id: string) => void }).onAction} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'More actions' });
    await userEvent.click(trigger);
    const menu = await screen.findByRole('menu', { name: 'More actions' });
    const del = within(menu).getByRole('menuitem', { name: /Delete/ });
    await expect(del).toHaveAttribute('aria-disabled', 'true');
    await expect(del).toHaveAccessibleDescription('This directory belongs to an extension.');
    // The reason is visible text, not tooltip-only (wait out the popover's entry fade).
    await waitFor(() =>
      expect(within(menu).getByText('This directory belongs to an extension.')).toBeVisible(),
    );

    // Type-ahead to "Move to", open its submenu with →, pick "Study".
    await userEvent.keyboard('m');
    await expect(within(menu).getByRole('menuitem', { name: 'Move to' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    const sub = await screen.findByRole('menu', { name: 'Move to' });
    await waitFor(() => expect(within(sub).getByRole('menuitem', { name: 'Work' })).toHaveFocus());
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Move to' })).toBeNull());
    await userEvent.keyboard('{ArrowRight}{ArrowDown}{Enter}');
    await expect((args as { onAction: ReturnType<typeof fn> }).onAction).toHaveBeenCalledWith(
      'move:study',
    );
    await waitFor(() => expect(trigger).toHaveFocus());

    // Checkable section: Month becomes checked.
    await userEvent.click(trigger);
    const menu2 = await screen.findByRole('menu', { name: 'More actions' });
    await expect(within(menu2).getByRole('menuitemradio', { name: 'Week' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(menu2).getByRole('menuitemradio', { name: 'Month' }));
    await expect(canvas.getByText('View: month')).toBeVisible();
  },
};

function ContextDemo({ onAction }: { readonly onAction: (id: string) => void }) {
  const [view, setView] = useState('week');
  const { targetProps, menu } = useContextMenu(entries(view, setView), 'Item actions', onAction);
  return (
    <>
      <button type="button" {...targetProps}>
        Dentist appointment
      </button>
      {menu}
    </>
  );
}

/** Right-click, Shift+F10 and the context-menu key open the same menu; focus returns after. */
export const ContextMenu: StoryObj = {
  args: { onAction: fn() },
  render: (args) => (
    <ContextDemo onAction={(args as { onAction: (id: string) => void }).onAction} />
  ),
  play: async ({ canvasElement, args }) => {
    const target = within(canvasElement).getByRole('button', { name: 'Dentist appointment' });
    target.focus();
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    const menu = await screen.findByRole('menu', { name: 'Item actions' });
    await waitFor(() => expect(within(menu).getAllByRole('menuitem')[0]).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await expect(target).toHaveFocus();

    await userEvent.pointer({ keys: '[MouseRight]', target });
    const menu2 = await screen.findByRole('menu', { name: 'Item actions' });
    await userEvent.click(within(menu2).getByRole('menuitem', { name: /Rename/ }));
    await expect((args as { onAction: ReturnType<typeof fn> }).onAction).toHaveBeenCalledWith(
      'rename',
    );
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  },
};
