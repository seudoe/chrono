import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentType, ReactElement } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { CounterStrip } from './CounterStrip.js';
import type { Counters, TrackerLinkedItem } from './model.js';
import { TrackerCard } from './TrackerCard.js';

const COUNTERS: Counters = { now: 1, active: 4, upcoming: 2, overdue: 3, today: 5 };
const ITEMS: TrackerLinkedItem[] = [
  { id: 'a', title: 'Register', status: 'completed', when: 'Mon 6 Jan' },
  { id: 'b', title: 'Old form', status: 'cancelled' },
  { id: 'c', title: 'Admit card', status: 'planned', when: 'Tue 14 Jan', role: 'Admit card' },
  { id: 'd', title: 'Exam day', status: 'planned', when: 'Sat 1 Feb' },
];

const meta: Meta = {
  title: 'Dashboard',
  decorators: [
    (Story: ComponentType): ReactElement => (
      <div style={{ inlineSize: '36rem' }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

export const Counters_: Story = {
  name: 'Counters',
  render: () => <CounterStrip counters={COUNTERS} onSelect={fn()} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overdue = canvas.getByRole('button', { name: /overdue/i });
    await expect(overdue.getAttribute('data-alert')).not.toBeNull();
    await userEvent.tab();
    await expect(canvas.getAllByRole('button')[0]).toHaveFocus();
  },
};

export const CountersCondensed: Story = {
  render: () => <CounterStrip counters={COUNTERS} onSelect={fn()} condensed />,
};

export const CountersStacked: Story = {
  render: () => <CounterStrip counters={COUNTERS} onSelect={fn()} stacked />,
};

export const Tracker: Story = {
  render: () => (
    <TrackerCard title="JEE Main 2027" status="in_progress" items={ITEMS} onOpenItem={fn()} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('1 of 3');
  },
};

export const TrackerStale: Story = {
  render: () => (
    <TrackerCard title="JEE Main 2027" status="awaiting_update" items={ITEMS} staleSince="12 Dec" />
  ),
};

export const TrackerDone: Story = {
  render: () => (
    <TrackerCard title="Driving licence" status="completed" items={ITEMS.slice(0, 2)} />
  ),
};
