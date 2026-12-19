import type { IanaZone, PlainDate } from '@synqroy/core';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { longTasksDuring } from '../../test/perf.js';
import { plusDays } from './dates.js';
import { allDay, at, timed } from './fixtures.js';
import type { CalendarEntry } from './model.js';
import { MonthGrid, type MonthGridProps } from './MonthGrid.js';
import { CalendarProvider } from './settings.js';

const NY = 'America/New_York' as IanaZone;
const NOW = at('2026-03-10T14:20', NY);

const withSettings: Decorator = (Story) => (
  <CalendarProvider settings={{ zone: NY, hourCycle: 'h12', showWeekNumbers: true }}>
    <div
      style={{ blockSize: '40rem', inlineSize: '56rem', display: 'flex', flexDirection: 'column' }}
    >
      <Story />
    </div>
  </CalendarProvider>
);

const meta: Meta<typeof MonthGrid> = {
  title: 'Calendar/MonthGrid',
  component: MonthGrid,
  decorators: [withSettings],
  args: { onOpenEntry: fn(), onOpenDay: fn(), onCreate: fn(), onNavigate: fn() },
};
export default meta;

const crowded = Array.from({ length: 7 }, (_, i) =>
  timed(
    `busy${String(i)}`,
    `2026-03-12T${String(8 + i).padStart(2, '0')}:00`,
    `2026-03-12T${String(9 + i).padStart(2, '0')}:00`,
    NY,
    {
      title: `Busy ${String(i + 1)}`,
    },
  ),
);

const MARCH: CalendarEntry[] = [
  allDay('trip', '2026-03-06', '2026-03-10', { title: 'Spring trip', color: 'amber' }),
  allDay('bday', '2026-03-10', '2026-03-11', { title: 'Birthday', color: 'pink' }),
  timed('standup', '2026-03-10T09:00', '2026-03-10T09:15', NY, {
    title: 'Standup',
    directory: 'Work',
  }),
  timed('interview', '2026-03-10T16:00', '2026-03-10T17:00', NY, {
    title: 'Technical interview',
    tentative: true,
    color: 'violet',
  }),
  timed('due', '2026-03-20T17:00', '2026-03-20T17:00', NY, {
    title: 'Homework 3',
    type: 'deadline',
    color: 'red',
  }),
  ...crowded,
];

/** Follows `onNavigate` like the app: PageDown shows April and keeps focus on the new date. */
function Navigating(props: MonthGridProps): ReactNode {
  const [date, setDate] = useState(props.date);
  return (
    <MonthGrid
      {...props}
      date={date}
      onNavigate={(d) => {
        props.onNavigate?.(d);
        setDate(d);
      }}
    />
  );
}

type Story = StoryObj<typeof MonthGrid>;

export const March: Story = {
  args: { date: '2026-03-10' as PlainDate, entries: MARCH, label: 'March 2026', now: NOW },
  render: (args) => <Navigating {...args} />,
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('grid', { name: 'March 2026' })).toBeInTheDocument();
    await expect(c.getAllByRole('columnheader', { name: 'Monday' })).toHaveLength(1);
    await expect(c.getAllByRole('row')).toHaveLength(7);

    await userEvent.tab();
    const today = document.activeElement as HTMLElement;
    await expect(today).toHaveAttribute('data-date', '2026-03-10');
    await expect(today).toHaveAttribute('aria-current', 'date');

    // Into the day: the day number first, then its items; Esc returns.
    await userEvent.keyboard('{Enter}');
    await expect(document.activeElement).toHaveAccessibleName('Tuesday 10 March');
    await userEvent.keyboard('{ArrowDown}');
    await expect(document.activeElement).toHaveAccessibleName(/^Birthday/);
    await userEvent.keyboard('{Escape}{ArrowRight}');
    await expect(document.activeElement).toHaveAttribute('data-date', '2026-03-11');
    await userEvent.keyboard('{Enter}');
    await expect(args.onCreate).toHaveBeenCalledWith('2026-03-11');

    await userEvent.keyboard('{PageDown}');
    await expect(args.onNavigate).toHaveBeenCalledWith('2026-04-11');
    await expect(document.activeElement).toHaveAttribute('data-date', '2026-04-11');
    await expect(c.getByRole('grid')).toBeInTheDocument();
  },
};

/** Every item in a crowded day can be opened (acceptance scenario 4). */
export const CrowdedDay: Story = {
  args: { date: '2026-03-10' as PlainDate, entries: MARCH, label: 'March 2026', now: NOW },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const more = c.getByRole('button', { name: /^\+\d more ?, Thursday 12 March$/ });
    const visible = c.getAllByRole('button', { name: /^Busy/ }).length;
    await userEvent.click(more);
    const dialog = await within(document.body).findByRole('dialog', { name: 'Thursday 12 March' });
    const listed = within(dialog).getAllByRole('button');
    await expect(visible + listed.length).toBe(7);
    const last = listed[listed.length - 1];
    if (!last) throw new Error('empty list');
    await userEvent.click(last);
    await expect(args.onOpenEntry).toHaveBeenCalledWith(expect.objectContaining({ id: 'busy6' }));
  },
};

const MANY: CalendarEntry[] = Array.from({ length: 3000 }, (_, i) => {
  const day = plusDays('2026-02-23' as PlainDate, i % 42);
  const hour = String(6 + (i % 14)).padStart(2, '0');
  return i % 10 === 0
    ? allDay(`m${String(i)}`, day, plusDays(day, 1 + (i % 3)), { title: `Period ${String(i)}` })
    : timed(`m${String(i)}`, `${day}T${hour}:00`, `${day}T${hour}:45`, NY, {
        title: `Item ${String(i)}`,
      });
});

function Mount({ entries }: { readonly entries: readonly CalendarEntry[] }): ReactNode {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShown((s) => !s);
        }}
      >
        Toggle
      </button>
      {shown && (
        <MonthGrid
          date={'2026-03-10' as PlainDate}
          entries={entries}
          label="March 2026"
          now={NOW}
        />
      )}
    </>
  );
}

/** Budget (prompt 03 §11.6): a month with 3 000 entries renders in under 100 ms (median). */
export const ThreeThousandChips: Story = {
  tags: ['perf'],
  render: () => <Mount entries={MANY} />,
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('button', { name: 'Toggle' });
    const times: number[] = [];
    // React renders a click's update in a microtask (plus the re-render after measuring the
    // row height): the next macrotask starts once all of it has committed.
    const nextTask = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    const longTasks = await longTasksDuring(async () => {
      for (let i = 0; i < 7; i += 1) {
        const t0 = performance.now();
        toggle.click();
        await nextTask();
        times.push(performance.now() - t0);
        await new Promise((r) => setTimeout(r, 30));
        toggle.click();
        await new Promise((r) => setTimeout(r, 30));
      }
    });
    times.sort((a, b) => a - b);
    await expect(times[3]).toBeLessThan(100);
    await expect(longTasks.filter((d) => d > 100)).toEqual([]);
  },
};
