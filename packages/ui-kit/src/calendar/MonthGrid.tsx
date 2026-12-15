import { useDayClicks, type DayClicks } from './useDayClicks.js';
import { dateInZone, instantFromEpochMs, type PlainDate } from '@kalends/core';
import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { dayOf, diffDays, isoWeekNumber, isoWeekday, monthWeeks, plusDays } from './dates.js';
import { EventChip } from './EventChip.js';
import { dateFormat, plainDateToUtc } from './format.js';
import { type LaneLayout, layoutAllDayLane } from './layout/all-day.js';
import type { CalendarEntry } from './model.js';
import styles from './month.module.css';
import { MoreEntries } from './MoreEntries.js';
import { useCalendarSettings } from './settings.js';
import { useNow } from './useNow.js';
import { dateGridTarget, logicalArrow, sameMonth } from './views.js';

export interface MonthGridProps {
  /** Any date in the month shown; also the initially focused date. */
  readonly date: PlainDate;
  /** Expanded occurrences overlapping the shown weeks. */
  readonly entries: readonly CalendarEntry[];
  /** Accessible name, e.g. "March 2026". */
  readonly label: string;
  readonly now?: number | undefined;
  readonly selectedId?: string | undefined;
  /** Always 6 weeks (stable layout), or only the weeks the month touches. */
  readonly fixedWeeks?: boolean | undefined;
  readonly onOpenEntry?: ((entry: CalendarEntry) => void) | undefined;
  /** The day number was activated: e.g. switch to that day's view. */
  readonly onOpenDay?: ((date: PlainDate) => void) | undefined;
  /** Enter on an empty day. */
  readonly onCreate?: ((date: PlainDate) => void) | undefined;
  /** Keyboard focus left the shown weeks (PageUp/Down, arrows past the edge): show its month. */
  readonly onNavigate?: ((date: PlainDate) => void) | undefined;
}

const ROW_PX = 22;
const HEAD_PX = 34;
const WEEKDAY_SHORT: Intl.DateTimeFormatOptions = { weekday: 'short' };
const WEEKDAY_LONG: Intl.DateTimeFormatOptions = { weekday: 'long' };
const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
const DAY_MONTH: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/**
 * Month view (prompt 03 §5.2): 6×7 (or 4–6×7) days from the week-start setting, entries as chips
 * (multi-day ones as bars across days), "+N more" for crowded days (UI guide §25.2). Full weekday
 * names for assistive technology. APG grid keyboard: arrows, Home/End, PageUp/PageDown (month),
 * Shift+PageUp/PageDown (year). Enter moves into a day's items (↑/↓ between them, Esc back);
 * on an empty day it creates.
 */
export function MonthGrid({
  date,
  entries,
  label,
  now: nowProp,
  selectedId,
  fixedWeeks = true,
  onOpenEntry,
  onOpenDay,
  onCreate,
  onNavigate,
}: MonthGridProps): ReactNode {
  const { t, locale } = useI18n();
  const settings = useCalendarSettings();
  const now = useNow(nowProp);
  const today = dateInZone(instantFromEpochMs(now), settings.zone);
  const weeks = useMemo(
    () => monthWeeks(date, settings.weekStart, fixedWeeks),
    [date, settings.weekStart, fixedWeeks],
  );
  const first = weeks[0] ?? date;
  const shownDays = weeks.length * 7;

  // Rows of chips that fit a day cell, from the rendered week height.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [maxRows, setMaxRows] = useState(4);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const read = (): void => {
      const week = el.querySelector<HTMLElement>('[data-week]');
      if (!week) return;
      setMaxRows(Math.max(1, Math.floor((week.offsetHeight - HEAD_PX - 2) / ROW_PX)));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const lanes = useMemo(() => {
    const byWeek: CalendarEntry[][] = weeks.map(() => []);
    for (const e of entries) {
      const s = Math.max(0, Math.floor(diffDays(first, e.startDate) / 7));
      const end = Math.min(weeks.length - 1, Math.floor((diffDays(first, e.endDate) - 1) / 7));
      for (let w = s; w <= end; w += 1) byWeek[w]?.push(e);
    }
    return weeks.map((start, w) => layoutAllDayLane(byWeek[w] ?? [], start, 7, { maxRows }));
  }, [entries, weeks, first, maxRows]);

  const [focused, setFocused] = useState<PlainDate>(date);
  const inRange = (d: PlainDate): boolean => {
    const i = diffDays(first, d);
    return i >= 0 && i < shownDays;
  };
  // Follow the app's date when it moves the month (toolbar), keep ours otherwise.
  const [lastDate, setLastDate] = useState(date);
  if (date !== lastDate) {
    setLastDate(date);
    if (!inRange(focused)) setFocused(date);
  }
  const activeDate = inRange(focused) ? focused : date;
  const [focusRequest, setFocusRequest] = useState(0);
  const lastRequest = useRef(0);
  const gridRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusRequest === lastRequest.current) return;
    if (!inRange(focused)) return; // waits for the app to show the month
    lastRequest.current = focusRequest;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    const cell = target.closest<HTMLElement>('[data-date]');
    if (!cell) return;
    // Inside a day: ↑/↓ between its items, Esc back to the day.
    if (target !== cell) {
      const items = [...cell.querySelectorAll<HTMLElement>('button')];
      const i = items.indexOf(target);
      if (e.key === 'Escape') {
        e.preventDefault();
        cell.focus();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && i >= 0) {
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
      }
      return;
    }
    const day = cell.dataset.date as PlainDate;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Into the day when it has items (its number first); an empty day creates.
      const buttons = [...cell.querySelectorAll<HTMLElement>('button')];
      const hasItems = buttons.some((b) => !('number' in b.dataset));
      if (hasItems || !onCreate) buttons[0]?.focus();
      else onCreate(day);
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = dateGridTarget(day, logicalArrow(e.key, rtl), e.shiftKey, settings.weekStart);
    if (next === undefined) return;
    e.preventDefault();
    if (!inRange(next) && !onNavigate) return;
    setFocused(next);
    setFocusRequest((n) => n + 1);
    if (!inRange(next) || !sameMonth(next, date)) onNavigate?.(next);
  };

  const clicks = useDayClicks(onCreate, onOpenDay);
  const ctx = { locale, zone: settings.zone };
  const short = dateFormat(ctx, WEEKDAY_SHORT, 'UTC');
  const long = dateFormat(ctx, WEEKDAY_LONG, 'UTC');
  const full = dateFormat(ctx, FULL_DATE, 'UTC');
  const dayMonth = dateFormat(ctx, DAY_MONTH, 'UTC');
  const weekNumbers = settings.showWeekNumbers;
  const style = {
    '--weeks': weeks.length,
    ...(weekNumbers ? { '--lead-track': '2.25rem' } : {}),
  } as CSSProperties;

  return (
    // The grid owns its keyboard model; days take focus with a roving tabindex.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus lives on the cells
    <div
      ref={gridRef}
      role="grid"
      aria-label={label}
      aria-readonly={!onCreate}
      className={styles.grid}
      style={style}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const d = (e.target as HTMLElement).dataset.date;
        if (d !== undefined) setFocused(d as PlainDate);
      }}
    >
      <div role="row" className={styles.headRow}>
        {weekNumbers && (
          <div role="columnheader" className={styles.weekHead}>
            <span className="kalends-visually-hidden">{t('calendar.week')}</span>
          </div>
        )}
        {Array.from({ length: 7 }, (_, i) => {
          const d = plusDays(first, i);
          return (
            <div key={d} role="columnheader" className={styles.weekday}>
              <span aria-hidden>{short.format(plainDateToUtc(d))}</span>
              <span className="kalends-visually-hidden">{long.format(plainDateToUtc(d))}</span>
            </div>
          );
        })}
      </div>
      <div ref={bodyRef} role="rowgroup" className={styles.body}>
        {weeks.map((start, w) => (
          <div key={start} role="row" className={styles.week} data-week="">
            {weekNumbers && (
              <div role="rowheader" className={styles.weekNumber}>
                <span aria-hidden>{isoWeekNumber(start)}</span>
                <span className="kalends-visually-hidden">
                  {t('calendar.weekNumber', { week: isoWeekNumber(start) })}
                </span>
              </div>
            )}
            {Array.from({ length: 7 }, (_, c) => {
              const d = plusDays(start, c);
              return (
                <DayCell
                  key={d}
                  date={d}
                  column={c}
                  lane={lanes[w]}
                  isFocusStop={d === activeDate}
                  isToday={d === today}
                  isOutside={!sameMonth(d, date)}
                  isWeekend={!settings.workingDays.includes(isoWeekday(d))}
                  fullLabel={full.format(plainDateToUtc(d))}
                  numberLabel={
                    dayOf(d) === 1 ? dayMonth.format(plainDateToUtc(d)) : String(dayOf(d))
                  }
                  selectedId={selectedId}
                  onOpenEntry={onOpenEntry}
                  onOpenDay={onOpenDay}
                  clicks={clicks}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

interface DayCellProps {
  readonly date: PlainDate;
  readonly column: number;
  readonly lane: LaneLayout | undefined;
  readonly isFocusStop: boolean;
  readonly isToday: boolean;
  readonly isOutside: boolean;
  readonly isWeekend: boolean;
  readonly fullLabel: string;
  readonly numberLabel: string;
  readonly selectedId: string | undefined;
  readonly onOpenEntry: ((entry: CalendarEntry) => void) | undefined;
  readonly onOpenDay: ((date: PlainDate) => void) | undefined;
  readonly clicks: DayClicks;
}

/** True for the day itself and its number, false for what is drawn in it. */
const onTheDay = (target: EventTarget): boolean =>
  (target as Element).closest('button:not([data-number]), a, [role="button"]') === null;

/** One day: its number (opens the day), bars starting here, and "+N more". Memoised. */
const DayCell = memo(function DayCell({
  date,
  column,
  lane,
  isFocusStop,
  isToday,
  isOutside,
  isWeekend,
  fullLabel,
  numberLabel,
  selectedId,
  onOpenEntry,
  onOpenDay,
  clicks,
}: DayCellProps): ReactNode {
  const hidden = lane?.hidden[column] ?? [];
  // A bar continuing from the previous week starts in this week's first column.
  const bars = lane?.bars.filter((b) => b.startColumn === column) ?? [];
  const number = (
    <>
      <span aria-hidden>{numberLabel}</span>
      <span className="kalends-visually-hidden">{fullLabel}</span>
    </>
  );
  return (
    // A click on the cell or its number adds an all-day item, a double click opens the day. Keyboard
    // users have the grid's own keys; an entry, a bar or "+N more" keeps its own action.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keys are handled by the grid
    <div
      role="gridcell"
      onClick={(e) => {
        if (onTheDay(e.target)) clicks.click(date, e.detail);
      }}
      onDoubleClick={(e) => {
        if (onTheDay(e.target)) clicks.doubleClick(date);
      }}
      className={styles.day}
      data-date={date}
      data-outside={isOutside || undefined}
      data-weekend={isWeekend || undefined}
      aria-current={isToday ? 'date' : undefined}
      tabIndex={isFocusStop ? 0 : -1}
    >
      {onOpenDay ? (
        <button type="button" className={styles.number} data-number="" tabIndex={-1}>
          {number}
        </button>
      ) : (
        <span className={styles.number}>{number}</span>
      )}
      {bars.map((b) => (
        <div
          key={b.entry.id}
          className={styles.bar}
          style={{ '--row': b.row, '--span': b.endColumn - b.startColumn } as CSSProperties}
        >
          <EventChip
            entry={b.entry}
            tabIndex={-1}
            focusKey={b.entry.id}
            continuesBefore={b.continuesBefore}
            continuesAfter={b.continuesAfter}
            isSelected={b.entry.id === selectedId}
            onPress={onOpenEntry}
            className={styles.chip}
          />
        </div>
      ))}
      {hidden.length > 0 && (
        <div
          className={styles.bar}
          style={{ '--row': lane?.rows ?? 0, '--span': 1 } as CSSProperties}
        >
          <MoreEntries
            entries={hidden}
            context={fullLabel}
            onOpenEntry={onOpenEntry}
            className={styles.chip}
          />
        </div>
      )}
    </div>
  );
});
