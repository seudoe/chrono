import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { DialogTrigger } from 'react-aria-components';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../forms/Button.js';
import { TextField } from '../forms/TextField.js';
import { AlertDialog, Dialog } from './Dialog.js';
import { Popover } from './Popover.js';

const meta: Meta = { title: 'Overlays/Dialogs and popovers' };
export default meta;

function DialogDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onPress={() => {
          setOpen(true);
        }}
      >
        Rename directory
      </Button>
      <Dialog
        title="Rename directory"
        isOpen={open}
        onOpenChange={setOpen}
        actions={
          <>
            <Button
              onPress={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onPress={() => {
                setOpen(false);
              }}
            >
              Rename
            </Button>
          </>
        }
      >
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- APG dialog pattern: focus the first field of a form dialog. */}
        <TextField label="Name" defaultValue="Semester 5" autoFocus />
      </Dialog>
    </>
  );
}

/** Focus moves into the dialog, Tab stays inside, Esc closes and focus returns to the trigger. */
export const ModalDialog: StoryObj = {
  render: () => <DialogDemo />,
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Rename directory' });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Rename directory' });
    await expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveFocus();
    // Focus is trapped: tabbing from the last button wraps inside the dialog.
    for (let i = 0; i < 6; i++) await userEvent.tab();
    await expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await expect(trigger).toHaveFocus();
  },
};

function AlertDemo({ onConfirm }: { readonly onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="danger"
        onPress={() => {
          setOpen(true);
        }}
      >
        Delete directory
      </Button>
      <AlertDialog
        title="Delete “Semester 5” and its 42 items?"
        isOpen={open}
        onOpenChange={setOpen}
        confirmLabel="Delete directory"
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
      >
        The items are moved to Trash for 30 days.
      </AlertDialog>
    </>
  );
}

/** Destructive confirmation: role alertdialog, names the object, focus starts on Cancel. */
export const DestructiveConfirm: StoryObj<{ onConfirm: () => void }> = {
  args: { onConfirm: fn() },
  render: (args) => <AlertDemo onConfirm={args.onConfirm} />,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete directory' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Semester 5/ });
    await expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    // Enter on the focused Cancel button never deletes.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await expect(args.onConfirm).not.toHaveBeenCalled();
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete directory' }));
    const again = await screen.findByRole('alertdialog');
    await userEvent.click(within(again).getByRole('button', { name: 'Delete directory' }));
    await expect(args.onConfirm).toHaveBeenCalledOnce();
  },
};

/** A non-modal popover with interactive content: Esc closes it and returns focus. */
export const PopoverDialog: StoryObj = {
  render: () => (
    <DialogTrigger>
      <Button icon="filter">Filters</Button>
      <Popover label="Filters" placement="bottom start">
        <TextField label="Contains text" />
      </Popover>
    </DialogTrigger>
  ),
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Filters' });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Filters' });
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(within(dialog).getByRole('textbox'));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await expect(trigger).toHaveFocus();
  },
};
