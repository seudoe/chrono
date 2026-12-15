import { dateInZone, instantFromEpochMs, type PlainDate } from '@kalends/core';
import { type ReactNode, useRef, useState } from 'react';
import { makeDate, yearOf } from './dates.js';
import { MiniMonth } from './MiniMonth.js';
import { useCalendarSettings } from './settings.js';
import { useDateFocus } from './useDateFocus.js';
import { useDayClicks } from './useDayClicks.js';
import { useNow } from './useNow.js';
import styles from './year.module.css';

export interface YearViewProps {
  /** Any date in the year; also the initially focused date. */
  readonly date: PlainDate;
  /** Items per day (`YYYY-MM-DD` → count): heat dots sized and ringed by level. */
  readonly counts: ReadonlyMap<string, number>;
  readonly label: string;
  readonly now?: number | undefined;
  /** A day was chosen: e.g. switch to that day's view. */
  readonly onOpenDay: (date: PlainDate) => void;
  /** With it, a click adds on that date and a double click opens it. */
  readonly onCreate?: ((date: PlainDate) => void) | undefined;
  /** Keyboard focus moved into another year: show it. */
  readonly onNavigate?: ((date: PlainDate) => void) | undefined;
}

/**
 * Year view (prompt 03 §5.2): twelve months with heat-intensity markers per day (size and a
 * ring as well as colour; counts spoken in each day's name). One roving focus across all
 * months with date-grid keys; Enter or a click opens the day.
 */
export function YearView({
  date,
  counts,
  label,
  now: nowProp,
  onOpenDay,
  onCreate,
  onNavigate,
}: YearViewProps): ReactNode {
  const clicks = useDayClicks(onCreate, onOpenDay);
  const settings = useCalendarSettings();
  const now = useNow(nowProp);
  const today = dateInZone(instantFromEpochMs(now), settings.zone);
  const ref = useRef<HTMLElement>(null);
  const year = yearOf(date);
  const focus = useDateFocus(ref, date, settings.weekStart, onOpenDay, (d) => {
    if (yearOf(d) !== year) onNavigate?.(d);
  });
  const [lastDate, setLastDate] = useState(date);
  if (date !== lastDate) {
    setLastDate(date);
    if (yearOf(focus.focused) !== yearOf(date)) focus.setFocused(date);
  }
  const focusStop = yearOf(focus.focused) === year ? focus.focused : date;

  return (
    // Keyboard for the months inside (one roving tabindex across them).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above
    <section ref={ref} className={styles.year} aria-label={label} onKeyDown={focus.onKeyDown}>
      {Array.from({ length: 12 }, (_, i) => {
        const month = makeDate(year, i + 1, 1);
        return (
          <MiniMonth
            key={month}
            month={month}
            weekStart={settings.weekStart}
            focusedDate={focusStop}
            today={today}
            counts={counts}
            marker="heat"
            showHeading
            onSelect={(d, detail) => {
              focus.setFocused(d);
              clicks.click(d, detail);
            }}
            onDoubleSelect={clicks.doubleClick}
          />
        );
      })}
    </section>
  );
}
