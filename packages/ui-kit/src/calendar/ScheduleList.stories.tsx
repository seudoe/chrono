import type { IanaZone, PlainDate } from '@synqroy/core';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { plusDays } from './dates.js';
import { allDay, at, timed } from './fixtures.js';
import type { CalendarEntry } from './model.js';
import { ScheduleList, type ScheduleListProps } from './ScheduleList.js';
import { CalendarProvider } from './settings.js';

const NY = 'America/New_York' as IanaZone;
const NOW = at('2026-03-10T14:20', NY);

const withSettings: Decorator = (Story) => (
  <CalendarProvider settings={{ zone: NY, hourCycle: 'h12' }}>
    <div
      style={{ blockSize: '28rem', inlineSize: '36rem', display: 'flex', flexDirection: 'column' }}
    >
      <Story />
    </div>
  </CalendarProvider>
);

const meta: Meta<typeof ScheduleList> = {
  title: 'Calendar/ScheduleList',
  component: ScheduleList,
  decorators: [withSettings],
  args: { onOpenEntry: fn() },
};
export default meta;

/** Two items a day on weekdays, nothing at weekends. */
function itemsFor(start: PlainDate, days: number): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  for (let d = 0; d < days; d += 1) {
    const date = plusDays(start, d);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    out.push(
      timed(`standup-${date}`, `${date}T09:00`, `${date}T09:15`, NY, {
        title: 'Standup',
        directory: 'Work',
        isRecurring: true,
      }),
      timed(`focus-${date}`, `${date}T13:00`, `${date}T15:00`, NY, {
        title: 'Focus time',
        color: 'teal',
      }),
    );
  }
  return out;
}

type Story = StoryObj<typeof ScheduleList>;

/** Today's heading, dimmed past items, empty days while a calendar loads (scenario 3). */
export const Agenda: Story = {
  args: {
    startDate: '2026-03-02' as PlainDate,
    days: 21,
    entries: [
      ...itemsFor('2026-03-02' as PlainDate, 21),
      allDay('trip', '2026-03-10', '2026-03-12', { title: 'Spring trip', color: 'amber' }),
    ],
    label: 'Schedule',
    now: NOW,
    showEmptyDays: true,
    loadingNote: 'Work is still loading.',
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('heading', { name: /^Tuesday 10 March/ })).toHaveAttribute(
      'aria-current',
      'date',
    );
    await expect(
      c.getByText('No items on Saturday 14 March. Work is still loading.'),
    ).toBeInTheDocument();

    // The focus stop is today's first item (the all-day trip), past items are dimmed.
    await userEvent.tab();
    await expect(document.activeElement).toHaveAccessibleName(/^Spring trip/);
    await userEvent.keyboard('{ArrowDown}');
    await expect(document.activeElement).toHaveAccessibleName(/^Standup ?, 9:00 – 9:15 am/);
    await expect(document.activeElement).toHaveAttribute('data-past');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onOpenEntry).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'focus-2026-03-10' }),
    );
    await userEvent.keyboard('{End}');
    await waitFor(() =>
      expect(document.activeElement).toHaveAccessibleName(/^Focus time ?, 1:00 – 3:00 pm/),
    );
    await expect(document.activeElement?.closest('[data-past]')).toBeNull();
  },
};

/** Loads a week at a time in both directions; prepending keeps the reading position. */
function Infinite(props: ScheduleListProps): ReactNode {
  const [range, setRange] = useState({ start: props.startDate, days: props.days });
  const [entries, setEntries] = useState(() => itemsFor(props.startDate, props.days));
  return (
    <ScheduleList
      {...props}
      startDate={range.start}
      days={range.days}
      entries={entries}
      onReachStart={() => {
        props.onReachStart?.();
        // A broken scroll anchor would ask forever: stop well before that hurts.
        if (range.days > 60) return;
        const start = plusDays(range.start, -7);
        setRange({ start, days: range.days + 7 });
        setEntries((e) => [...itemsFor(start, 7), ...e]);
      }}
      onReachEnd={() => {
        props.onReachEnd?.();
        if (range.days > 60) return;
        setEntries((e) => [...e, ...itemsFor(plusDays(range.start, range.days), 7)]);
        setRange({ start: range.start, days: range.days + 7 });
      }}
    />
  );
}

export const InfiniteScroll: Story = {
  args: {
    startDate: '2026-03-09' as PlainDate,
    days: 14,
    entries: [],
    label: 'Schedule',
    now: NOW,
    onReachStart: fn(),
    onReachEnd: fn(),
  },
  render: (args) => <Infinite {...args} />,
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const region = c.getByRole('region', { name: 'Schedule' });
    // Today is near the first loaded day: the week before loads once on mount.
    await waitFor(() => expect(args.onReachStart).toHaveBeenCalledTimes(1));
    await expect(region.scrollTop).toBeGreaterThan(0);
    // At the top again: one more week is prepended and the reading position is kept.
    region.scrollTop = 0;
    await waitFor(() => expect(args.onReachStart).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(region.scrollTop).toBeGreaterThan(0));
    const top = region.getBoundingClientRect().top;
    const reading = c.getByRole('heading', { name: /^Monday 2 March/ }).getBoundingClientRect().top;
    await expect(Math.abs(reading - top)).toBeLessThan(4);
    region.scrollTop = region.scrollHeight;
    await waitFor(() => expect(args.onReachEnd).toHaveBeenCalled());
  },
};
