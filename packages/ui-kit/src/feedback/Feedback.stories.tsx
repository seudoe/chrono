import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../forms/Button.js';
import { KeyboardShortcut } from './KeyboardShortcut.js';
import {
  Banner,
  EmptyState,
  ErrorState,
  InlineMessage,
  ProgressBar,
  Skeleton,
} from './Messages.js';
import { Spinner } from './Spinner.js';
import { createToastQueue, ToastRegion } from './Toast.js';

const meta: Meta = { title: 'Feedback/Messages and status' };
export default meta;

const stack = { display: 'grid', gap: 'var(--space-6)', maxInlineSize: '36rem' } as const;

function ToastDemo({ onUndo }: { readonly onUndo: () => void }) {
  const [queue] = useState(() => createToastQueue());
  return (
    <>
      <Button
        onPress={() =>
          queue.add(
            {
              title: 'Moved “Lab report” to Semester 5',
              tone: 'success',
              action: { label: 'Undo', onAction: onUndo },
            },
            { timeout: 8000 },
          )
        }
      >
        Move item
      </Button>
      <ToastRegion queue={queue} />
    </>
  );
}

/** Toast with Undo: announced politely, the action closes it, and the region is a landmark. */
export const ToastWithUndo: StoryObj<{ onUndo: () => void }> = {
  args: { onUndo: fn() },
  render: (args) => <ToastDemo onUndo={args.onUndo} />,
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Move item' }));
    const region = await screen.findByRole('region', { name: 'Notifications' });
    const toast = await within(region).findByRole('alertdialog');
    await expect(toast).toHaveTextContent('Moved “Lab report” to Semester 5');
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await expect(args.onUndo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    // A second toast can be dismissed with its close button.
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Move item' }));
    const second = await screen.findByRole('alertdialog');
    await userEvent.click(within(second).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  },
};

export const BannersAndMessages: StoryObj = {
  render: () => (
    <div style={stack}>
      <Banner tone="warning" actions={<Button>Retry now</Button>}>
        You&apos;re offline. Changes are saved on this device and will sync when you reconnect.
      </Banner>
      <Banner tone="info">Safe mode: extensions are turned off.</Banner>
      <InlineMessage tone="warning">Moving here lets GitHub read this item.</InlineMessage>
      <InlineMessage tone="danger">
        Couldn&apos;t save “Lab report”. It&apos;s kept as a draft.
      </InlineMessage>
      <InlineMessage tone="success">Saved on this device. Waiting to sync.</InlineMessage>
      <InlineMessage tone="info">This calendar is read-only.</InlineMessage>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Banners are status regions; every tone has a named icon, so meaning is not colour alone.
    await expect(canvas.getAllByRole('status')).toHaveLength(2);
    await expect(canvas.getAllByRole('img', { name: 'Warning' })).toHaveLength(2);
    await expect(canvas.getByRole('img', { name: 'Error' })).toBeInTheDocument();
  },
};

export const Progress: StoryObj = {
  render: () => (
    <div style={stack}>
      <ProgressBar
        label="Importing calendar"
        value={12}
        maxValue={40}
        valueLabel="12 of 40 items"
      />
      <ProgressBar label="Syncing" />
      <Spinner label="Loading items" />
      <Skeleton lines={3} label="Loading schedule" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = canvas.getByRole('progressbar', { name: 'Importing calendar' });
    await expect(bar).toHaveAttribute('aria-valuenow', '12');
    await expect(bar).toHaveAttribute('aria-valuetext', '12 of 40 items');
    await expect(canvas.getByRole('progressbar', { name: 'Syncing' })).not.toHaveAttribute(
      'aria-valuenow',
    );
    await expect(canvas.getByRole('progressbar', { name: 'Loading items' })).toBeInTheDocument();
    await expect(canvas.getByRole('status', { name: 'Loading schedule' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  },
};

/** "No data" and "couldn't load" look and read differently (UI-guide §20). */
export const EmptyVersusError: StoryObj = {
  render: () => (
    <div style={{ ...stack, gridTemplateColumns: '1fr 1fr', maxInlineSize: '56rem' }}>
      <EmptyState
        title="No items on 5 December."
        action={<Button variant="primary">Create item</Button>}
      >
        Items you add to this day appear here.
      </EmptyState>
      <ErrorState
        title="Couldn’t load your calendar."
        action={<Button icon="refresh">Try again</Button>}
        detail="Error DB_LOCKED"
      >
        Nothing was lost. Your items are still on this device.
      </ErrorState>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('region', { name: 'No items on 5 December.' }),
    ).toBeInTheDocument();
    const error = canvas.getByRole('region', { name: 'Couldn’t load your calendar.' });
    await expect(within(error).getByRole('img', { name: 'Error' })).toBeInTheDocument();
    await expect(within(error).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  },
};

/** Platform-aware shortcuts: symbols on macOS, names elsewhere; always spoken as words. */
export const Shortcuts: StoryObj = {
  render: () => (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto auto',
        gap: 'var(--space-4)',
        justifyContent: 'start',
      }}
    >
      <dt>Command palette (Windows/Linux)</dt>
      <dd>
        <KeyboardShortcut keys="Mod+Shift+P" platform="other" />
      </dd>
      <dt>Command palette (macOS)</dt>
      <dd>
        <KeyboardShortcut keys="Mod+Shift+P" platform="mac" />
      </dd>
      <dt>Move later (macOS)</dt>
      <dd>
        <KeyboardShortcut keys="Alt+ArrowDown" platform="mac" />
      </dd>
      <dt>Chord</dt>
      <dd>
        <KeyboardShortcut keys="Mod+K Mod+S" platform="other" />
      </dd>
    </dl>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Control Shift P')).toBeInTheDocument();
    await expect(canvas.getByText('Command Shift P')).toBeInTheDocument();
    await expect(canvas.getByText('Option ArrowDown')).toBeInTheDocument();
    await expect(canvas.getByText('Control K, Control S')).toBeInTheDocument();
    await expect(canvas.getAllByText('⌘')).toHaveLength(1);
  },
};
