import type { IanaZone, PlainDate } from '@synqroy/core';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useMemo, useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { CalendarToolbar } from './CalendarToolbar.js';
import { plusDays } from './dates.js';
import { allDay, at, timed } from './fixtures.js';
import { MiniCalendar } from './MiniCalendar.js';
import type { CalendarEntry } from './model.js';
import { MonthGrid } from './MonthGrid.js';
import { ScheduleList } from './ScheduleList.js';
import { CalendarProvider } from './settings.js';
import { TimeGrid } from './TimeGrid.js';
import { type CalendarView, rangeTitle, visibleRange } from './views.js';
import { YearView } from './YearView.js';
import { useI18n } from '../i18n/I18nProvider.js';

const NY = 'America/New_York' as IanaZone;
const NOW = at('2026-03-10T14:20', NY);
const TODAY = '2026-03-10' as PlainDate;
/** Visible text with ICU's thin spaces as plain spaces. */
const plain = (el: HTMLElement): string => el.textContent.replace(/\s/gu, ' ');

const withSettings: Decorator = (Story) => (
  <CalendarProvider settings={{ zone: NY, hourCycle: 'h12' }}>
    <Story />
  </CalendarProvider>
);

const meta: Meta = { title: 'Calendar/Navigation', decorators: [withSettings] };
export default meta;

function entriesAround(start: PlainDate, days: number): CalendarEntry[] {
  const out: CalendarEntry[] = [
    allDay('trip', '2026-03-20', '2026-03-23', { title: 'Spring trip', color: 'amber' }),
  ];
  for (let d = 0; d < days; d += 1) {
    const date = plusDays(start, d);
    if (d % 3 === 0)
      out.push(
        timed(`gym-${date}`, `${date}T07:00`, `${date}T08:00`, NY, {
          title: 'Gym',
          color: 'green',
        }),
      );
    if (d % 2 === 0)
      out.push(
        timed(`call-${date}`, `${date}T11:00`, `${date}T11:30`, NY, {
          title: 'Call',
          color: 'blue',
        }),
      );
  }
  return out;
}
const ENTRIES = entriesAround('2026-01-01' as PlainDate, 180);
const COUNTS = new Map<string, number>();
for (const e of ENTRIES) COUNTS.set(e.startDate, (COUNTS.get(e.startDate) ?? 0) + 1);

/** Toolbar + mini calendar + every view, wired like the app (UI guide §25.2). */
function Workspace(): ReactNode {
  const { t, locale } = useI18n();
  const [view, setView] = useState<CalendarView>('week');
  const [date, setDate] = useState(TODAY);
  const [nDays, setNDays] = useState(3);
  const range = visibleRange(view, date, 1, nDays);
  const label = rangeTitle(view, date, 1, { locale }, t, nDays);
  const entries = useMemo(() => ENTRIES, []);
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '17rem 1fr',
        blockSize: '40rem',
        inlineSize: '72rem',
      }}
    >
      <MiniCalendar
        value={date}
        onChange={setDate}
        highlight={range}
        counts={COUNTS}
        label="Date picker"
        now={NOW}
      />
      <div style={{ display: 'flex', flexDirection: 'column', minBlockSize: 0 }}>
        <CalendarToolbar
          view={view}
          onViewChange={setView}
          date={date}
          onDateChange={setDate}
          today={TODAY}
          nDays={nDays}
          onNDaysChange={setNDays}
          onCreate={fn()}
        />
        <div style={{ flex: 1, minBlockSize: 0 }}>
          {(view === 'day' || view === 'week' || view === 'nday') && (
            <TimeGrid
              startDate={range.start}
              days={range.days}
              entries={entries}
              label={label}
              now={NOW}
            />
          )}
          {view === 'month' && (
            <MonthGrid
              date={date}
              entries={entries}
              label={label}
              now={NOW}
              onNavigate={setDate}
              onOpenDay={(d) => {
                setDate(d);
                setView('day');
              }}
            />
          )}
          {view === 'year' && (
            <YearView
              date={date}
              counts={COUNTS}
              label={label}
              now={NOW}
              onNavigate={setDate}
              onOpenDay={(d) => {
                setDate(d);
                setView('day');
              }}
            />
          )}
          {view === 'schedule' && (
            <ScheduleList
              startDate={range.start}
              days={range.days}
              entries={entries}
              label={label}
              now={NOW}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Open a date directly, then return to Today (acceptance scenario 2); views keep the date. */
export const Workspace_: StoryObj = {
  name: 'Workspace',
  render: () => <Workspace />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const title = c.getByRole('heading', { level: 2, name: /Mar 2026$/ });
    await expect(plain(title)).toBe('9 – 15 Mar 2026');

    // Open 26 March from the mini calendar.
    await userEvent.click(c.getByRole('gridcell', { name: /^Thursday, 26 March 2026/ }));
    await waitFor(() => expect(plain(title)).toBe('23 – 29 Mar 2026'));
    // The month view keeps the date; Today comes back.
    await userEvent.click(c.getByRole('radio', { name: 'Month' }));
    // Two grids per month: the mini calendar and the month view, both following the date.
    await expect(c.getAllByRole('grid', { name: 'March 2026' })).toHaveLength(2);
    const toolbar = within(c.getByRole('group', { name: 'Calendar navigation' }));
    await userEvent.click(toolbar.getByRole('button', { name: 'Next month' }));
    await expect(c.getAllByRole('grid', { name: 'April 2026' })).toHaveLength(2);
    await userEvent.click(toolbar.getByRole('button', { name: 'Today' }));
    await expect(c.getAllByRole('grid', { name: 'March 2026' })).toHaveLength(2);
    await expect(document.activeElement).toHaveTextContent('Today');

    // N days: the stepper changes the range.
    await userEvent.click(c.getByRole('radio', { name: 'Days' }));
    const days = c.getByRole('textbox', { name: 'Days' });
    await userEvent.clear(days);
    await userEvent.type(days, '5{Enter}');
    await waitFor(() => expect(plain(title)).toBe('10 – 14 Mar 2026'));
    await expect(c.getByRole('button', { name: 'Next 5 days' })).toBeInTheDocument();
  },
};

export const MiniCalendarKeyboard: StoryObj = {
  args: { onChange: fn() },
  render: (args) => (
    <MiniCalendar
      value={TODAY}
      onChange={(args as { onChange: (d: PlainDate) => void }).onChange}
      counts={COUNTS}
      highlight={{ start: '2026-03-09' as PlainDate, days: 7 }}
      label="Date picker"
      now={NOW}
    />
  ),
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole('grid', { name: 'March 2026' })).toBeInTheDocument();
    // Days with items say how many.
    await expect(
      c.getByRole('gridcell', { name: /^Tuesday, 10 March 2026, \d items?$/ }),
    ).toHaveAttribute('aria-current', 'date');
    // Previous month, next month, then the days.
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await expect(document.activeElement).toHaveAttribute('data-date', '2026-03-10');
    // Past the month edge pages the month.
    await userEvent.keyboard('{PageDown}{End}{ArrowRight}');
    await expect(c.getByRole('grid', { name: 'April 2026' })).toBeInTheDocument();
    await expect(document.activeElement).toHaveAttribute('data-date', '2026-04-13');
    await userEvent.keyboard('{Enter}');
    await expect((args as { onChange: ReturnType<typeof fn> }).onChange).toHaveBeenCalledWith(
      '2026-04-13',
    );
  },
};

export const Year: StoryObj = {
  args: { onOpenDay: fn(), onNavigate: fn() },
  render: (args) => (
    <div style={{ blockSize: '40rem', inlineSize: '64rem', display: 'flex' }}>
      <YearView
        date={TODAY}
        counts={COUNTS}
        label="2026"
        now={NOW}
        onOpenDay={(args as { onOpenDay: (d: PlainDate) => void }).onOpenDay}
        onNavigate={(args as { onNavigate: (d: PlainDate) => void }).onNavigate}
      />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getAllByRole('grid')).toHaveLength(12);
    await userEvent.tab();
    await expect(document.activeElement).toHaveAttribute('data-date', '2026-03-10');
    await userEvent.keyboard('{PageDown}{Enter}');
    await expect((args as { onOpenDay: ReturnType<typeof fn> }).onOpenDay).toHaveBeenCalledWith(
      '2026-04-10',
    );
    await userEvent.keyboard('{Shift>}{PageDown}{/Shift}');
    await expect((args as { onNavigate: ReturnType<typeof fn> }).onNavigate).toHaveBeenCalledWith(
      '2027-04-10',
    );
  },
};
