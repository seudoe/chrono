import { dateInZone, instantFromEpochMs, type PlainDate } from '@kalends/core';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { cx } from '../utils/props.js';
import { useMeasuredSize } from '../utils/useMeasuredSize.js';
import { EventRow } from './EventRow.js';
import { dateFormat, plainDateToUtc } from './format.js';
import type { CalendarEntry } from './model.js';
import { type ScheduleRow, scheduleRows } from './schedule.js';
import styles from './schedule.module.css';
import { useCalendarSettings } from './settings.js';
import { useNow } from './useNow.js';

export interface ScheduleListProps {
  /** The loaded window: `days` days from `startDate`. Extend it from `onReachStart/End`. */
  readonly startDate: PlainDate;
  readonly days: number;
  readonly entries: readonly CalendarEntry[];
  readonly label: string;
  /** Scrolled to on mount (default: today when loaded, else the first day). */
  readonly initialDate?: PlainDate | undefined;
  readonly now?: number | undefined;
  readonly selectedId?: string | undefined;
  /** Rows for days without items ("No items on 5 December."). */
  readonly showEmptyDays?: boolean | undefined;
  /** Muted (still ≥ 4.5:1) items that already ended. */
  readonly dimPast?: boolean | undefined;
  /** Added to empty-day rows while some sources load ("Work is still loading."). */
  readonly loadingNote?: string | undefined;
  readonly onOpenEntry?: ((entry: CalendarEntry) => void) | undefined;
  /** Near the first / last loaded day: load more (infinite scroll both ways). */
  readonly onReachStart?: (() => void) | undefined;
  readonly onReachEnd?: (() => void) | undefined;
}

const DAY_HEADING: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
const EDGE_ROWS = 6;

/**
 * Schedule (agenda) view (prompt 03 §5.2): chronological day groups with sticky headings,
 * virtualised, loading more in both directions while keeping the scroll position when days are
 * prepended. It is the accessible alternative to every spatial view: day headings are real
 * headings, every entry a button with its full name. ↑/↓ move between entries, Home/End,
 * PageUp/PageDown by ten; focus stays mounted while scrolling.
 */
export function ScheduleList({
  startDate,
  days,
  entries,
  label,
  initialDate,
  now: nowProp,
  selectedId,
  showEmptyDays = false,
  dimPast = true,
  loadingNote,
  onOpenEntry,
  onReachStart,
  onReachEnd,
}: ScheduleListProps): ReactNode {
  const { t, locale } = useI18n();
  const settings = useCalendarSettings();
  const now = useNow(nowProp);
  const today = dateInZone(instantFromEpochMs(now), settings.zone);
  const rows = useMemo(
    () => scheduleRows(entries, startDate, days, showEmptyDays),
    [entries, startDate, days, showEmptyDays],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const headProbe = useRef<HTMLDivElement>(null);
  const rowProbe = useRef<HTMLDivElement>(null);
  const headHeight = useMeasuredSize(headProbe, 32);
  const rowHeight = useMeasuredSize(rowProbe, 44);
  const sizeOf = (row: ScheduleRow | undefined): number =>
    row?.kind === 'day' ? headHeight : rowHeight;

  const [focusKey, setFocusKey] = useState<string | null>(null);
  const focusIndex = useMemo(() => {
    const i = focusKey === null ? -1 : rows.findIndex((r) => r.key === focusKey);
    if (i >= 0) return i;
    // Until something is focused: the first entry on or after the initial date.
    const target = initialDate ?? today;
    const from = rows.findIndex((r) => r.kind === 'entry' && r.date >= target);
    return from >= 0 ? from : rows.findIndex((r) => r.kind === 'entry');
  }, [rows, focusKey, initialDate, today]);
  const headerIndices = useMemo(
    () => rows.flatMap((r, i) => (r.kind === 'day' ? [i] : [])),
    [rows],
  );
  const activeHeader = useRef(0);

  // TanStack Virtual returns fresh functions each render (see Tree).
  // eslint-disable-next-line react-hooks/incompatible-library -- known
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => sizeOf(rows[i]),
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 10,
    rangeExtractor: (range) => {
      // The day heading above the first visible row stays mounted (sticky), and so does the
      // focused row.
      activeHeader.current = [...headerIndices].reverse().find((i) => i <= range.startIndex) ?? 0;
      const indices = new Set([activeHeader.current, ...defaultRangeExtractor(range)]);
      if (focusIndex >= 0) indices.add(focusIndex);
      return [...indices].sort((a, b) => a - b);
    },
  });

  useEffect(() => {
    virtualizer.measure();
  }, [headHeight, rowHeight, virtualizer]);

  // Scroll to the initial date once rows exist.
  const initialised = useRef(false);
  useLayoutEffect(() => {
    if (initialised.current || rows.length === 0) return;
    initialised.current = true;
    const target = initialDate ?? today;
    const i = rows.findIndex((r) => r.kind === 'day' && r.date >= target);
    if (i > 0) virtualizer.scrollToIndex(i, { align: 'start' });
  });

  // Keep the first visible row in place when days are prepended (or removed above it). The
  // anchor is recorded after each commit, so a commit that changes the rows restores from the
  // anchor of the commit before it.
  const anchor = useRef<{ key: string; offset: number } | null>(null);
  const firstKey = rows[0]?.key;
  const previousFirst = useRef(firstKey);
  const items = virtualizer.getVirtualItems();
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (previousFirst.current !== firstKey) {
      previousFirst.current = firstKey;
      const a = anchor.current;
      const i = a ? rows.findIndex((r) => r.key === a.key) : -1;
      if (a && i >= 0) {
        let top = 0;
        for (let k = 0; k < i; k += 1) top += sizeOf(rows[k]);
        scroller.scrollTop = top + a.offset;
        virtualizer.scrollToOffset(top + a.offset);
      }
    }
    const offset = scroller.scrollTop;
    const first = virtualizer.getVirtualItems().find((v) => v.end > offset);
    const key = first ? rows[first.index]?.key : undefined;
    if (first && key !== undefined) anchor.current = { key, offset: offset - first.start };
  });

  // Infinite loading: ask once per data change when the scroll position nears an edge. Read
  // the scroller itself: right after a prepend the virtualizer's range still reflects the old
  // offset (its scroll event comes later) and would ask again and again.
  const range = virtualizer.range;
  const asked = useRef({ start: '', end: '' });
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || rows.length === 0) return;
    const edge = EDGE_ROWS * rowHeight;
    const signature = `${String(rows.length)}|${rows[0]?.key ?? ''}`;
    if (scroller.scrollTop < edge && asked.current.start !== signature) {
      asked.current.start = signature;
      onReachStart?.();
    }
    const bottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (bottom < edge && asked.current.end !== signature) {
      asked.current.end = signature;
      onReachEnd?.();
    }
  }, [range, rows, rowHeight, onReachStart, onReachEnd]);

  const [focusRequest, setFocusRequest] = useState(0);
  const lastRequest = useRef(0);
  useLayoutEffect(() => {
    if (focusRequest === lastRequest.current || focusIndex < 0) return;
    lastRequest.current = focusRequest;
    virtualizer.scrollToIndex(focusIndex, { align: 'auto' });
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-key="${CSS.escape(rows[focusIndex]?.key ?? '')}"]`)
      ?.focus({ preventScroll: true });
  });

  const focusable = useMemo(() => rows.flatMap((r, i) => (r.kind === 'entry' ? [i] : [])), [rows]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const pos = focusable.indexOf(focusIndex);
    const last = focusable.length - 1;
    const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 };
    let next: number | undefined;
    if (e.key in step) next = focusable[Math.min(last, Math.max(0, pos + (step[e.key] ?? 0)))];
    else if (e.key === 'Home') next = focusable[0];
    else if (e.key === 'End') next = focusable[last];
    if (next === undefined) return;
    e.preventDefault();
    setFocusKey(rows[next]?.key ?? null);
    setFocusRequest((n) => n + 1);
  };

  const heading = dateFormat({ locale, zone: settings.zone }, DAY_HEADING, 'UTC');
  const dayName = (date: PlainDate): string => heading.format(plainDateToUtc(date));

  return (
    // Arrow keys move between the entry buttons inside (roving tabindex).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above
    <div
      ref={scrollRef}
      role="region"
      aria-label={label}
      className={styles.schedule}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const key = (e.target as HTMLElement).dataset.key;
        if (key !== undefined) setFocusKey(key);
      }}
    >
      <div ref={headProbe} className={cx(styles.dayHeading, styles.probe)} aria-hidden />
      <div ref={rowProbe} className={cx(styles.item, styles.probe)} aria-hidden />
      {rows.length === 0 && <p className={styles.nothing}>{t('calendar.scheduleEmpty')}</p>}
      <div role="none" className={styles.sizer} style={{ blockSize: virtualizer.getTotalSize() }}>
        {items.map((v) => {
          const row = rows[v.index];
          if (!row) return null;
          const sticky = row.kind === 'day' && v.index === activeHeader.current;
          const style = sticky
            ? { blockSize: v.size }
            : { blockSize: v.size, transform: `translateY(${String(v.start)}px)` };
          if (row.kind === 'day') {
            const isToday = row.date === today;
            return (
              <h3
                key={row.key}
                className={cx(styles.dayHeading, sticky ? styles.sticky : styles.positioned)}
                style={style}
                aria-current={isToday ? 'date' : undefined}
              >
                {dayName(row.date)}
                {isToday && <span className={styles.todayTag}>{t('calendar.today')}</span>}
              </h3>
            );
          }
          const isStop = v.index === focusIndex;
          if (row.kind === 'empty') {
            return (
              <p
                key={row.key}
                className={cx(styles.item, styles.empty, styles.positioned)}
                style={style}
              >
                {t('calendar.noItemsOn', { date: dayName(row.date) })}
                {loadingNote !== undefined && ` ${loadingNote}`}
              </p>
            );
          }
          const past =
            dimPast &&
            (row.entry.kind === 'allDay' ? row.entry.endDate <= today : row.entry.endMs <= now);
          return (
            <div key={row.key} className={cx(styles.item, styles.positioned)} style={style}>
              <EventRow
                entry={row.entry}
                focusKey={row.key}
                tabIndex={isStop ? 0 : -1}
                isPast={past}
                isSelected={row.entry.id === selectedId}
                onPress={onOpenEntry}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
