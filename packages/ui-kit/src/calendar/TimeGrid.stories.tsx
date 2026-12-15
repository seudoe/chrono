import type { IanaZone, PlainDate } from '@kalends/core';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { allDay, at, timed } from './fixtures.js';
import { type CalendarEntry, timedRange } from './model.js';
import { CalendarProvider } from './settings.js';
import { TimeGrid, type TimeGridProps, type TimeRange } from './TimeGrid.js';

const NY = 'America/New_York' as IanaZone;
const MON = '2026-03-09' as PlainDate;
const NOW = at('2026-03-10T14:20', NY);

const withSettings: Decorator = (Story) => (
  <CalendarProvider settings={{ zone: NY, hourCycle: 'h12', snapMinutes: 15 }}>
    <div
      style={{ blockSize: '36rem', inlineSize: '60rem', display: 'flex', flexDirection: 'column' }}
    >
      <Story />
    </div>
  </CalendarProvider>
);

const meta: Meta<typeof TimeGrid> = {
  title: 'Calendar/TimeGrid',
  component: TimeGrid,
  decorators: [withSettings],
  args: {
    onOpenEntry: fn(),
    onCreate: fn(),
    onCreateAllDay: fn(),
    onMove: fn(),
    onResize: fn(),
    onRequestMove: fn(),
  },
};
export default meta;

const WEEK: CalendarEntry[] = [
  timed('standup', '2026-03-10T09:00', '2026-03-10T09:15', NY, {
    title: 'Standup',
    directory: 'Work',
    isRecurring: true,
  }),
  timed('interview', '2026-03-10T16:00', '2026-03-10T17:00', NY, {
    title: 'Technical interview',
    directory: 'Career / Internships',
    priority: 3,
    tentative: true,
    color: 'violet',
  }),
  timed('review', '2026-03-10T10:00', '2026-03-10T11:30', NY, {
    title: 'Design review',
    color: 'teal',
  }),
  timed('lunch', '2026-03-10T10:30', '2026-03-10T12:00', NY, {
    title: 'Lunch & learn',
    color: 'amber',
  }),
  timed('night', '2026-03-11T22:00', '2026-03-12T02:00', NY, {
    title: 'Night shift',
    color: 'graphite',
  }),
  timed('ci', '2026-03-12T13:00', '2026-03-12T14:00', NY, {
    title: 'CI report',
    managedBy: 'GitHub',
    isReadOnly: true,
    color: 'green',
  }),
  timed('due', '2026-03-13T17:00', '2026-03-13T17:00', NY, {
    title: 'Homework 3',
    type: 'deadline',
    color: 'red',
  }),
  allDay('conf', '2026-03-08', '2026-03-11', { title: 'Conference', color: 'blue' }),
  allDay('bday', '2026-03-12', '2026-03-13', { title: 'Birthday', color: 'pink' }),
];

/** A week whose entries follow keyboard and drag changes, like the app would. */
function Interactive(props: TimeGridProps) {
  const [entries, setEntries] = useState(props.entries);
  const apply = (entry: CalendarEntry, range: TimeRange): void => {
    setEntries((list) =>
      list.map((e) =>
        e.id === entry.id ? { ...e, ...timedRange(range.startMs, range.endMs, NY) } : e,
      ),
    );
  };
  return (
    <TimeGrid
      {...props}
      entries={entries}
      onMove={(e, r) => {
        props.onMove?.(e, r);
        apply(e, r);
      }}
      onResize={(e, r) => {
        props.onResize?.(e, r);
        apply(e, r);
      }}
    />
  );
}

type Story = StoryObj<typeof TimeGrid>;

/** Week view: today marker, now line, overlaps, all-day lane, a midnight-crossing shift. */
export const Week: Story = {
  args: { startDate: MON, days: 7, entries: WEEK, label: 'Week of 9 March 2026', now: NOW },
  render: (args) => <Interactive {...args} />,
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const grid = c.getByRole('grid', { name: 'Week of 9 March 2026' });
    await expect(c.getByRole('columnheader', { name: 'Tuesday 10 March' })).toHaveAttribute(
      'aria-current',
      'date',
    );
    // Scrolled near "now" (14:20 − 90 min) for today.
    await expect(grid.scrollTop).toBeGreaterThan(0);

    // Keyboard create: the focus stop is today at 9 AM; ↓ then Enter creates 10–11 AM.
    await userEvent.tab();
    await expect(document.activeElement).toHaveAttribute('data-key', 's:1:9');
    await userEvent.keyboard('{ArrowDown}'); // the standup, which starts in the 9 AM hour
    await expect(document.activeElement).toHaveAccessibleName(/^Standup/);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onCreate).toHaveBeenCalledWith({
      startMs: at('2026-03-10T10:00', NY),
      endMs: at('2026-03-10T11:00', NY),
    });

    // Move without dragging (acceptance scenario 5).
    await userEvent.keyboard('{ArrowUp}');
    await expect(document.activeElement).toHaveAccessibleName(/^Standup/);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await expect(args.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'standup' }), {
      startMs: at('2026-03-10T09:15', NY),
      endMs: at('2026-03-10T09:30', NY),
    });
    await expect(await c.findByText(/^Standup moved to/)).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName(/^Standup ?, 9:15/));
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await expect(args.onMove).toHaveBeenLastCalledWith(expect.anything(), {
      startMs: at('2026-03-11T09:15', NY),
      endMs: at('2026-03-11T09:30', NY),
    });
    await userEvent.keyboard('m');
    await expect(args.onRequestMove).not.toHaveBeenCalled(); // focus fell back to a slot
  },
};

/** Read-only items refuse changes with a spoken reason; M opens the move editor. */
export const KeyboardRefusal: Story = {
  args: { startDate: MON, days: 7, entries: WEEK, label: 'Week', now: NOW },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const ci = c.getByRole('button', { name: /^CI report/ });
    ci.focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await expect(args.onMove).not.toHaveBeenCalled();
    await expect(
      await c.findByText("CI report is read-only and can't be changed"),
    ).toBeInTheDocument();
    c.getByRole('button', { name: /^Technical interview/ }).focus();
    await userEvent.keyboard('m');
    await expect(args.onRequestMove).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'interview' }),
    );
  },
};

const pointer = (target: Element, type: string, x: number, y: number): void => {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      button: 0,
      isPrimary: true,
      pointerId: 1,
    }),
  );
};

/** Drag to move: snapped preview with the proposed time, committed on release. */
export const DragMove: Story = {
  args: { startDate: MON, days: 7, entries: WEEK, label: 'Week', now: NOW },
  render: (args) => <Interactive {...args} />,
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const block = c.getByRole('button', { name: /^Technical interview/ });
    block.scrollIntoView({ block: 'center' });
    const hour = c.getAllByRole('row').at(3)?.offsetHeight ?? 48;
    const r = block.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + 10;
    pointer(block, 'pointerdown', x, y);
    pointer(window as unknown as Element, 'pointermove', x, y + hour);
    pointer(window as unknown as Element, 'pointermove', x, y + hour * 1.5);
    await expect(await c.findByText(/^Technical interview: Tue 10 Mar, 5:30/)).toBeInTheDocument();
    pointer(window as unknown as Element, 'pointerup', x, y + hour * 1.5);
    await expect(args.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 'interview' }), {
      startMs: at('2026-03-10T17:30', NY),
      endMs: at('2026-03-10T18:30', NY),
    });
    await expect(args.onOpenEntry).not.toHaveBeenCalled();
    // The post-drag click guard doesn't outlive the drag: the next click opens the item.
    await new Promise((r) => setTimeout(r, 10));
    await userEvent.click(c.getByRole('button', { name: /^Technical interview/ }));
    await expect(args.onOpenEntry).toHaveBeenCalledTimes(1);
  },
};

const CROWDED: CalendarEntry[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) =>
  timed(id, '2026-03-10T10:00', `2026-03-10T1${String(1 + (i % 3))}:00`, NY, {
    title: `Meeting ${id.toUpperCase()}`,
  }),
);

/** Overlaps past the readable width fold into "+N more", which lists every entry. */
export const CrowdedDay: Story = {
  args: {
    startDate: '2026-03-10' as PlainDate,
    days: 1,
    entries: CROWDED,
    label: 'Tuesday',
    now: NOW,
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getAllByRole('button', { name: /^Meeting/ })).toHaveLength(3);
    await userEvent.click(c.getByRole('button', { name: /^\+3 more/ }));
    const list = await within(document.body).findByRole('dialog');
    await expect(within(list).getAllByRole('button')).toHaveLength(3);
    await userEvent.click(within(list).getByRole('button', { name: /^Meeting D/ }));
    await expect(args.onOpenEntry).toHaveBeenCalledWith(expect.objectContaining({ id: 'd' }));
  },
};

const withKolkata: Decorator = (Story) => (
  <CalendarProvider settings={{ secondZone: 'Asia/Kolkata' as IanaZone, showWeekNumbers: true }}>
    <Story />
  </CalendarProvider>
);

/** Two zones: the gutter shows Kolkata time beside New York (acceptance scenario 8). */
export const SecondZone: Story = {
  args: {
    startDate: '2026-03-08' as PlainDate,
    days: 3,
    entries: WEEK,
    label: 'Three days',
    now: NOW,
  },
  decorators: [withKolkata],
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByText('GMT+5:30')).toBeInTheDocument();
    // 8 March is the spring-forward day in New York: midnight there is 10:30 AM in Kolkata.
    await expect(c.getByText(/^10:30 am$/i)).toBeInTheDocument();
    await expect(c.getByText('Week 10')).toBeInTheDocument();
  },
};
