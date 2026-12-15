import type { IanaZone, PlainDate } from '@kalends/core';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { longTasksDuring } from '../../test/perf.js';
import { EventBlock } from './EventBlock.js';
import { EventChip } from './EventChip.js';
import { EventRow } from './EventRow.js';
import { allDay, timed } from './fixtures.js';
import { layoutAllDayLane } from './layout/all-day.js';
import { layoutTimedEvents } from './layout/timed.js';
import { CalendarProvider } from './settings.js';

const NY = 'America/New_York' as IanaZone;

/** Accessible-name pattern: flex children may put a space before each comma. */
const named = (name: string): RegExp =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&').replaceAll(',', ' ?,')}$`, 'u');
const DAY = '2026-03-10' as PlainDate;

const withZone: Decorator = (Story) => (
  <CalendarProvider settings={{ zone: NY, hourCycle: 'h12' }}>
    <Story />
  </CalendarProvider>
);

const meta: Meta = { title: 'Calendar/Entries', decorators: [withZone] };
export default meta;

const INTERVIEW = timed('interview', `${DAY}T16:00`, `${DAY}T17:00`, NY, {
  title: 'Technical interview',
  directory: 'Career / Internships',
  priority: 3,
  tentative: true,
  color: 'violet',
});

const STATES = [
  INTERVIEW,
  timed('standup', `${DAY}T09:00`, `${DAY}T09:15`, NY, {
    title: 'Standup',
    directory: 'Work',
    isRecurring: true,
  }),
  timed('due', `${DAY}T23:59`, `${DAY}T23:59`, NY, {
    title: 'Homework 3',
    type: 'deadline',
    overdue: true,
    color: 'red',
  }),
  timed('gym', `${DAY}T07:00`, `${DAY}T08:00`, NY, {
    title: 'Gym',
    cancelled: true,
    color: 'green',
  }),
  timed('review', `${DAY}T11:00`, `${DAY}T12:00`, NY, {
    title: 'Code review',
    completed: true,
    color: 'teal',
    managedBy: 'GitHub',
    isReadOnly: true,
  }),
  timed('private', `${DAY}T13:00`, `${DAY}T14:00`, NY, {
    title: 'Therapy',
    directory: 'Health',
    isPrivate: true,
  }),
];

/** Every state cue: words in the name, glyphs and shapes on screen (never colour alone). */
export const States: StoryObj = {
  render: () => (
    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(3, 14rem)' }}>
      {STATES.map((e) => (
        <EventBlock key={e.id} entry={e} style={{ blockSize: '3.5rem' }} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('button', { name: /^Technical interview/ })).toHaveAccessibleName(
      named('Technical interview, 4:00 – 5:00 pm, Career / Internships, High priority, Tentative'),
    );
    await expect(c.getByRole('button', { name: /^Homework 3/ })).toHaveAccessibleName(
      named('Homework 3, 11:59 pm, Deadline, Overdue'),
    );
    // A private block names nothing but "Busy" and the time.
    await expect(c.getByRole('button', { name: /^Busy/ })).toHaveAccessibleName(
      named('Busy, 1:00 – 2:00 pm'),
    );
    await expect(c.queryByText('Therapy')).toBeNull();
  },
};

/** Sizes: tiny keeps a 24 px target and hides the time visually (still spoken). */
export const BlockSizes: StoryObj = {
  args: { onPress: fn() },
  render: (args) => (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
      {(['tiny', 'short', 'regular'] as const).map((size) => (
        <EventBlock
          key={size}
          entry={{ ...INTERVIEW, id: size }}
          size={size}
          onPress={(args as { onPress: () => void }).onPress}
          style={{
            inlineSize: '10rem',
            blockSize: size === 'tiny' ? 24 : size === 'short' ? 32 : 64,
          }}
        />
      ))}
      <EventBlock
        entry={timed('night', '2026-03-09T22:00', `${DAY}T02:00`, NY, { title: 'Night shift' })}
        continuesBefore
        style={{ inlineSize: '10rem', blockSize: 64 }}
      />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const tiny = c.getAllByRole('button')[0];
    if (!tiny) throw new Error('no blocks');
    await expect(tiny.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
    await userEvent.click(tiny);
    await expect((args as { onPress: ReturnType<typeof fn> }).onPress).toHaveBeenCalled();
    await expect(c.getByRole('button', { name: /^Night shift/ })).toHaveAccessibleName(
      /Continues from the previous day$/,
    );
  },
};

/** Chips: all-day bars with continuation, timed chips with a dot and start time. */
export const Chips: StoryObj = {
  render: () => (
    <div style={{ display: 'grid', gap: 4, inlineSize: '12rem' }}>
      <EventChip
        entry={allDay('trip', '2026-03-07', '2026-03-12', {
          title: 'Conference trip',
          color: 'amber',
        })}
        continuesBefore
        continuesAfter
      />
      <EventChip entry={allDay('bday', DAY, '2026-03-11', { title: 'Birthday', color: 'pink' })} />
      <EventChip entry={INTERVIEW} />
      <EventChip entry={STATES[1] ?? INTERVIEW} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('button', { name: /^Birthday/ })).toHaveAccessibleName(
      named('Birthday, All day'),
    );
    await expect(c.getByRole('button', { name: /^Conference trip/ })).toHaveAccessibleName(
      named(
        'Conference trip, Sat 7 Mar – Wed 11 Mar, Continues from the previous day, Continues on the next day',
      ),
    );
  },
};

/** Schedule rows, with past items dimmed. */
export const Rows: StoryObj = {
  render: () => (
    <div style={{ display: 'grid', inlineSize: '32rem' }}>
      {STATES.map((e, i) => (
        <EventRow key={e.id} entry={e} isPast={i === 3} isSelected={i === 0} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /^Standup/ }),
    ).toHaveAccessibleName(named('Standup, 9:00 – 9:15 am, Work, Repeats'));
  },
};

const CROWDED = [
  timed('a', `${DAY}T09:00`, `${DAY}T12:00`, NY, { title: 'Workshop', color: 'blue' }),
  timed('b', `${DAY}T09:00`, `${DAY}T10:00`, NY, { title: 'Call', color: 'green' }),
  timed('c', `${DAY}T10:00`, `${DAY}T11:00`, NY, { title: 'Review', color: 'amber' }),
  timed('d', `${DAY}T10:30`, `${DAY}T11:30`, NY, { title: 'Lunch prep', color: 'pink' }),
  timed('e', `${DAY}T10:30`, `${DAY}T11:00`, NY, { title: 'Sync', color: 'teal' }),
  timed('f', `${DAY}T10:30`, `${DAY}T11:00`, NY, { title: 'Ping', color: 'red' }),
  timed('g', `${DAY}T13:00`, `${DAY}T14:00`, NY, { title: 'Focus', color: 'violet' }),
  timed('h', `${DAY}T13:30`, `${DAY}T13:40`, NY, { title: 'Quick', color: 'cyan' }),
];

/** Layout preview: columns, expansion and "+N more" in one day column (09:00–15:00). */
export const DayLayout: StoryObj = {
  render: () => {
    const { segments, overflow } = layoutTimedEvents(CROWDED, DAY, NY, { maxColumns: 4 });
    const top = (m: number) => `${String(((m - 540) / 60) * 3)}rem`;
    return (
      <div
        style={{
          position: 'relative',
          inlineSize: '24rem',
          blockSize: '18rem',
          border: '1px solid var(--divider-subtle)',
        }}
      >
        {segments.map((s) => (
          <EventBlock
            key={s.entry.id}
            entry={s.entry}
            size={
              s.endMinute - s.startMinute < 30
                ? 'tiny'
                : s.endMinute - s.startMinute < 50
                  ? 'short'
                  : 'regular'
            }
            style={{
              position: 'absolute',
              insetBlockStart: top(s.startMinute),
              blockSize: `calc(${top(s.endMinute)} - ${top(s.startMinute)} - 2px)`,
              insetInlineStart: `${String((s.column / s.columns) * 100)}%`,
              inlineSize: `calc(${String((s.span / s.columns) * 100)}% - 2px)`,
            }}
          />
        ))}
        {overflow.map((o) => (
          <span
            key={o.startMinute}
            style={{
              position: 'absolute',
              insetBlockStart: top(o.startMinute),
              insetInlineStart: '75%',
              font: 'var(--font-caption)',
            }}
          >
            +{o.entries.length}
          </span>
        ))}
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    // The 9:00–12:00 cluster needs 5 columns: 3 stay visible (4 blocks), 2 fold into "+2";
    // the 13:00 cluster adds 2.
    await expect(within(canvasElement).getAllByRole('button')).toHaveLength(6);
    await expect(within(canvasElement).getByText('+2')).toBeVisible();
  },
};

const LANE = [
  allDay('trip', '2026-03-07', '2026-03-11', { title: 'Trip', color: 'amber' }),
  allDay('conf', DAY, '2026-03-13', { title: 'Conference', color: 'blue' }),
  allDay('fri', '2026-03-13', '2026-03-17', { title: 'Long weekend', color: 'green' }),
];

/** All-day lane over a week, with continuation off both edges. */
export const AllDayLane: StoryObj = {
  render: () => {
    const { bars, rows } = layoutAllDayLane(LANE, '2026-03-09' as PlainDate, 7);
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 6rem)',
          gridTemplateRows: `repeat(${String(rows)}, 22px)`,
          gap: 2,
        }}
      >
        {bars.map((b) => (
          <EventChip
            key={b.entry.id}
            entry={b.entry}
            continuesBefore={b.continuesBefore}
            continuesAfter={b.continuesAfter}
            style={{
              gridColumn: `${String(b.startColumn + 1)} / ${String(b.endColumn + 1)}`,
              gridRow: b.row + 1,
            }}
          />
        ))}
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /^Long weekend/ }),
    ).toHaveAccessibleName(/Continues on the next day$/);
  },
};

const FIVE_HUNDRED = Array.from({ length: 500 }, (_, i) => {
  const start = 6 * 60 + ((i * 37) % (14 * 60));
  const len = 15 + ((i * 13) % 120);
  const hhmm = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return timed(
    `p${String(i)}`,
    `${DAY}T${hhmm(start)}`,
    `${DAY}T${hhmm(Math.min(start + len, 1439))}`,
    NY,
  );
});

/** Budget (prompt 03 §11.6): `layoutTimedEvents` lays out 500 occurrences in under 4 ms (median). */
export const LayoutBudget: StoryObj = {
  tags: ['perf'],
  render: () => <p>Layout budget</p>,
  play: async () => {
    for (let i = 0; i < 20; i += 1) layoutTimedEvents(FIVE_HUNDRED, DAY, NY); // warm-up
    const times: number[] = [];
    const longTasks = await longTasksDuring(async () => {
      for (let i = 0; i < 31; i += 1) {
        const t0 = performance.now();
        layoutTimedEvents(FIVE_HUNDRED, DAY, NY);
        times.push(performance.now() - t0);
      }
      await Promise.resolve();
    });
    times.sort((a, b) => a - b);
    await expect(times[15]).toBeLessThan(4);
    await expect(longTasks).toEqual([]);
  },
};
