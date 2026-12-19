import type { IanaZone, PlainDate } from '@synqroy/core';
import { useDayClicks } from './useDayClicks.js';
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
import { cx } from '../utils/props.js';
import { isoWeekNumber, isoWeekday, plusDays } from './dates.js';
import { type DragPreview, PreviewStore, useGridDrag, usePreviewState } from './drag.js';
import { EventBlock } from './EventBlock.js';
import { EventChip } from './EventChip.js';
import { dateFormat, type FormatContext, plainDateToUtc } from './format.js';
import { layoutAllDayLane } from './layout/all-day.js';
import { type DayFrame, dayFrame } from './layout/day.js';
import { layoutTimedEvents, type TimedLayout, type TimedSegment } from './layout/timed.js';
import type { CalendarEntry } from './model.js';
import { MoreEntries } from './MoreEntries.js';
import { useCalendarSettings } from './settings.js';
import {
  buildFocusModel,
  nextFocus,
  segmentKey,
  shiftDays,
  slotKey,
  wallToMs,
} from './time-grid.js';
import styles from './time-grid.module.css';
import { useNow } from './useNow.js';

export interface TimeRange {
  readonly startMs: number;
  readonly endMs: number;
}

export interface TimeGridProps {
  /** First day shown, and how many (1 = day view, 7 = week, 2–14 = N-day). */
  readonly startDate: PlainDate;
  readonly days: number;
  /** Expanded occurrences overlapping the range (timed and all-day). */
  readonly entries: readonly CalendarEntry[];
  /** Accessible name of the grid, e.g. the toolbar's range title. */
  readonly label: string;
  /** Current time (epoch ms); defaults to a clock ticking each minute. */
  readonly now?: number | undefined;
  readonly selectedId?: string | undefined;
  /** Rows of all-day bars before "+N more". */
  readonly allDayMaxRows?: number | undefined;
  /** Readable column limit before overlaps fold into "+N more". */
  readonly maxColumns?: number | undefined;
  /** Length of an item created by a click or Enter on a slot. */
  readonly defaultMinutes?: number | undefined;
  readonly onOpenEntry?: ((entry: CalendarEntry) => void) | undefined;
  readonly onCreate?: ((range: TimeRange) => void) | undefined;
  readonly onCreateAllDay?: ((date: PlainDate) => void) | undefined;
  /** A double click on a day's header or all-day cell; a click adds there. */
  readonly onOpenDay?: ((date: PlainDate) => void) | undefined;
  readonly onMove?: ((entry: CalendarEntry, range: TimeRange) => void) | undefined;
  readonly onResize?: ((entry: CalendarEntry, range: TimeRange) => void) | undefined;
  /** `M` on a focused entry: open the move editor (date/time fields). */
  readonly onRequestMove?: ((entry: CalendarEntry) => void) | undefined;
  /** Someone tried to move or resize a read-only entry. */
  readonly onReadOnlyAttempt?: ((entry: CalendarEntry) => void) | undefined;
  /** Refuse a drop with a reason (shown and announced), e.g. a read-only destination. */
  readonly canDrop?:
    ((entry: CalendarEntry | undefined, range: TimeRange) => string | undefined) | undefined;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: 'short' };
const FULL_DAY: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
const SHORT_DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const HOUR: Intl.DateTimeFormatOptions = { hour: 'numeric' };
const HOUR_MINUTE: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const ZONE_NAME: Intl.DateTimeFormatOptions = { timeZoneName: 'short' };

const sizeOf = (minutes: number): 'tiny' | 'short' | 'regular' =>
  minutes < 30 ? 'tiny' : minutes < 55 ? 'short' : 'regular';

/**
 * Day, week and N-day views (prompt 03 §5.2): hour rows, an all-day lane, a time gutter in the
 * viewer zone (plus an optional second zone), the now line, weekend and off-hours tints.
 *
 * Semantics: `role="grid"`; columns are days, rows are hours; each hour of each day is a
 * focusable cell. Keyboard: arrows move (↑/↓ through slots and the items in them, ←/→ across
 * days), Home/End, Ctrl+Home/End, PageUp/PageDown; Enter on a slot creates, on an item opens.
 * On a focused item: `M` opens the move editor, Alt+↑/↓ shifts by the snap step, Alt+Shift+↑/↓
 * resizes, Alt+←/→ moves by a day. Every drag has these keyboard equivalents.
 */
export function TimeGrid({
  startDate,
  days,
  entries,
  label,
  now: nowProp,
  selectedId,
  allDayMaxRows = 3,
  maxColumns = 4,
  defaultMinutes = 60,
  onOpenEntry,
  onCreate,
  onCreateAllDay,
  onOpenDay,
  onMove,
  onResize,
  onRequestMove,
  onReadOnlyAttempt,
  canDrop,
}: TimeGridProps): ReactNode {
  const { t, locale } = useI18n();
  const settings = useCalendarSettings();
  const { zone, snapMinutes: snap } = settings;
  const ctx: FormatContext = { locale, zone, hourCycle: settings.hourCycle };
  const now = useNow(nowProp);

  const dates = useMemo(
    () => Array.from({ length: days }, (_, i) => plusDays(startDate, i)),
    [startDate, days],
  );
  const frames = useMemo(() => dates.map((d) => dayFrame(d, zone)), [dates, zone]);
  const timedLayouts = useMemo(
    () => dates.map((d) => layoutTimedEvents(entries, d, zone, { maxColumns })),
    [entries, dates, zone, maxColumns],
  );
  const lane = useMemo(
    () =>
      layoutAllDayLane(
        entries.filter((e) => e.kind === 'allDay'),
        startDate,
        days,
        { maxRows: allDayMaxRows },
      ),
    [entries, startDate, days, allDayMaxRows],
  );
  const model = useMemo(() => buildFocusModel(timedLayouts, lane.bars), [timedLayouts, lane.bars]);
  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const todayIndex = frames.findIndex((f) => now >= f.startMs && now < f.endMs);
  const workStartHour = Math.floor(settings.workingHours.start / 60);
  const [focusKey, setFocusKey] = useState(() => slotKey(Math.max(0, todayIndex), workStartHour));
  // A key whose element disappeared (moved entry, new range) falls back to a slot.
  const activeKey = model.position.has(focusKey)
    ? focusKey
    : slotKey(Math.max(0, todayIndex), workStartHour);
  const [focusRequest, setFocusRequest] = useState(0);
  const lastRequest = useRef(0);

  const gridRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const store = useMemo(() => new PreviewStore(), []);

  // Scroll to working hours (or to now, for today) once; keep focus targets clear of the header.
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const row = bodyRef.current?.firstElementChild as HTMLElement | null;
    if (!grid || !row) return;
    grid.style.scrollPaddingBlockStart = `${String(headRef.current?.offsetHeight ?? 0)}px`;
    if (scrolled.current) return;
    scrolled.current = true;
    const frame = frames[todayIndex];
    const minute = frame ? Math.max(0, frame.wallMinute(now) - 90) : settings.workingHours.start;
    grid.scrollTop = (minute / 60) * row.offsetHeight;
  });

  useLayoutEffect(() => {
    if (focusRequest === lastRequest.current) return;
    lastRequest.current = focusRequest;
    gridRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeKey)}"]`)?.focus();
  }, [focusRequest, activeKey]);

  const describeRange = (startMs: number, endMs: number): string =>
    dateFormat(ctx, { ...SHORT_DAY, ...HOUR_MINUTE }).formatRange(startMs, endMs);

  const refusalFor = (entry: CalendarEntry | undefined, range: TimeRange): string | undefined => {
    if (entry?.isReadOnly) return t('calendar.readOnlyRefused', { title: entry.title });
    return canDrop?.(entry, range);
  };

  const onPointerDown = useGridDrag(bodyRef, store, {
    dates,
    zone,
    snap,
    defaultMinutes,
    entryById: (id) => entryById.get(id),
    segmentStart: (id, day) =>
      timedLayouts[day]?.segments.find((s) => s.entry.id === id)?.startMinute,
    describe: (p: DragPreview) =>
      p.refused ??
      t('calendar.proposed', {
        title: p.entry ? p.entry.title : t('calendar.newItem'),
        time: describeRange(p.startMs, p.endMs),
      }),
    refusal: (p) => refusalFor(p.entry, p),
    cancelled: t('calendar.dragCancelled'),
    onCreate,
    onMove,
    onResize,
    onReadOnlyAttempt,
  });

  const keyboardChange = (
    entry: CalendarEntry,
    range: TimeRange,
    kind: 'move' | 'resize',
  ): void => {
    const refused = refusalFor(entry, range);
    if (refused !== undefined) {
      store.set({ announcement: refused });
      if (entry.isReadOnly) onReadOnlyAttempt?.(entry);
      return;
    }
    const time = describeRange(range.startMs, range.endMs);
    if (kind === 'move') {
      onMove?.(entry, range);
      store.set({ announcement: t('calendar.movedTo', { title: entry.title, time }) });
    } else {
      onResize?.(entry, range);
      store.set({ announcement: t('calendar.resizedTo', { title: entry.title, time }) });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key === undefined) return;
    const pos = model.position.get(key);
    if (!pos) return;
    const entryId = key.startsWith('e:')
      ? key.slice(2, key.lastIndexOf('@'))
      : key.startsWith('b:')
        ? key.slice(2)
        : undefined;
    const entry = entryId === undefined ? undefined : entryById.get(entryId);

    if (entry && e.altKey && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = snap * 60_000;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir =
          (e.key === 'ArrowRight') !== (getComputedStyle(e.currentTarget).direction === 'rtl')
            ? 1
            : -1;
        if (onMove)
          keyboardChange(
            entry,
            {
              startMs: shiftDays(entry.startMs, dir, zone),
              endMs: shiftDays(entry.endMs, dir, zone),
            },
            'move',
          );
      } else if (entry.kind === 'timed') {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        if (e.shiftKey) {
          const endMs = Math.max(entry.startMs + step, entry.endMs + dir * step);
          if (onResize) keyboardChange(entry, { startMs: entry.startMs, endMs }, 'resize');
        } else if (onMove) {
          keyboardChange(
            entry,
            { startMs: entry.startMs + dir * step, endMs: entry.endMs + dir * step },
            'move',
          );
        }
      }
      return;
    }
    if (entry && (e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (onRequestMove) {
        e.preventDefault();
        onRequestMove(entry);
      }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && key.startsWith('s:')) {
      e.preventDefault();
      const date = dates[pos.day];
      if (date && onCreate) {
        const startMs = wallToMs(date, pos.hour * 60, zone);
        onCreate({ startMs, endMs: wallToMs(date, pos.hour * 60 + defaultMinutes, zone) });
      }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && key.startsWith('a:')) {
      e.preventDefault();
      const date = dates[pos.day];
      if (date) onCreateAllDay?.(date);
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const navKey =
      rtl && e.key === 'ArrowLeft'
        ? 'ArrowRight'
        : rtl && e.key === 'ArrowRight'
          ? 'ArrowLeft'
          : e.key;
    const next = nextFocus(model, key, navKey, e.ctrlKey || e.metaKey);
    if (next === undefined) return;
    e.preventDefault();
    setFocusKey(next);
    setFocusRequest((n) => n + 1);
  };

  const clicks = useDayClicks(onCreateAllDay, onOpenDay);
  const emptyPart = (target: EventTarget): boolean =>
    (target as Element).closest('button, a, [role="button"]') === null;
  const gutters = settings.secondZone === undefined ? 1 : 2;
  const gridStyle = { '--days': days, '--tg-gutters': gutters } as CSSProperties;
  const weekdayFmt = dateFormat(ctx, WEEKDAY, 'UTC');
  const fullDayFmt = dateFormat(ctx, FULL_DAY, 'UTC');
  const isWeekend = (date: PlainDate): boolean => !settings.workingDays.includes(isoWeekday(date));
  const firstFrame = frames[0];

  return (
    <>
      {/* The grid owns its keyboard model; cells and items take focus with a roving tabindex. */}
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus lives on the cells */}
      <div
        ref={gridRef}
        role="grid"
        aria-label={label}
        aria-readonly={!onCreate && !onMove}
        className={styles.grid}
        style={gridStyle}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const key = (e.target as HTMLElement).dataset.key;
          if (key !== undefined && model.position.has(key)) setFocusKey(key);
        }}
      >
        <div ref={headRef} role="rowgroup" className={styles.head}>
          <div role="row" className={styles.row}>
            <div role="columnheader" className={styles.corner}>
              <span className="synqroy-visually-hidden">{t('calendar.time')}</span>
              {settings.showWeekNumbers && (
                <span>
                  <span aria-hidden>
                    {t('calendar.weekNumberShort', { week: isoWeekNumber(startDate) })}
                  </span>
                  <span className="synqroy-visually-hidden">
                    {t('calendar.weekNumber', { week: isoWeekNumber(startDate) })}
                  </span>
                </span>
              )}
            </div>
            {gutters === 2 && (
              <div role="columnheader" className={styles.corner}>
                {zoneLabel(ctx, settings.secondZone, firstFrame)}
              </div>
            )}
            {dates.map((date, i) => (
              // The all-day cell below is the keyboard way to add on this date.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- as above
              <div
                key={date}
                role="columnheader"
                onClick={(e) => {
                  clicks.click(date, e.detail);
                }}
                onDoubleClick={() => {
                  clicks.doubleClick(date);
                }}
                className={styles.dayHeader}
                data-weekend={isWeekend(date) || undefined}
                aria-current={i === todayIndex ? 'date' : undefined}
              >
                <span aria-hidden className={styles.weekday}>
                  {weekdayFmt.format(plainDateToUtc(date))}
                </span>
                <span aria-hidden className={styles.dayNumber}>
                  {Number(date.slice(8, 10))}
                </span>
                <span className="synqroy-visually-hidden">
                  {fullDayFmt.format(plainDateToUtc(date))}
                </span>
              </div>
            ))}
          </div>
          <div
            role="row"
            className={styles.row}
            style={
              {
                '--lane-rows': Math.max(
                  1,
                  lane.rows + (lane.hidden.some((h) => h.length > 0) ? 1 : 0),
                ),
              } as CSSProperties
            }
          >
            <div
              role="rowheader"
              className={styles.laneLabel}
              style={{ gridColumn: `span ${String(gutters)}` }}
            >
              {t('calendar.allDay')}
            </div>
            {dates.map((date, d) => {
              const key = `a:${String(d)}`;
              const hidden = lane.hidden[d] ?? [];
              return (
                // Enter on the focused cell adds too; the grid handles its keys.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- as above
                <div
                  key={date}
                  role="gridcell"
                  onClick={(e) => {
                    if (emptyPart(e.target)) clicks.click(date, e.detail);
                  }}
                  onDoubleClick={(e) => {
                    if (emptyPart(e.target)) clicks.doubleClick(date);
                  }}
                  className={styles.laneCell}
                  data-key={key}
                  tabIndex={activeKey === key ? 0 : -1}
                  // Cells holding items are read by their content (plus the row and column
                  // headers): a label would hide the items' names (label-in-name).
                  aria-label={
                    lane.bars.some((b) => b.startColumn === d) || hidden.length > 0
                      ? undefined
                      : t('calendar.allDayCell', { date: fullDayFmt.format(plainDateToUtc(date)) })
                  }
                >
                  {lane.bars
                    .filter((b) => b.startColumn === d)
                    .map((b) => (
                      <div
                        key={b.entry.id}
                        className={styles.laneBar}
                        style={
                          { '--row': b.row, '--span': b.endColumn - b.startColumn } as CSSProperties
                        }
                      >
                        <EventChip
                          entry={b.entry}
                          focusKey={`b:${b.entry.id}`}
                          tabIndex={activeKey === `b:${b.entry.id}` ? 0 : -1}
                          continuesBefore={b.continuesBefore}
                          continuesAfter={b.continuesAfter}
                          isSelected={b.entry.id === selectedId}
                          onPress={onOpenEntry}
                        />
                      </div>
                    ))}
                  {hidden.length > 0 && (
                    <div
                      className={styles.laneMore}
                      style={{ '--row': lane.rows } as CSSProperties}
                    >
                      <MoreEntries
                        entries={hidden}
                        context={t('calendar.allDayCell', {
                          date: fullDayFmt.format(plainDateToUtc(date)),
                        })}
                        onOpenEntry={onOpenEntry}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {}
        <div ref={bodyRef} role="rowgroup" className={styles.body} onPointerDown={onPointerDown}>
          {HOURS.map((hour) => (
            <div key={hour} role="row" className={cx(styles.row, styles.hourRow)} data-hour={hour}>
              <div role="rowheader" className={styles.hourLabel}>
                <span>{hourLabel(ctx, hour)}</span>
              </div>
              {gutters === 2 && (
                <div role="rowheader" className={styles.hourLabel}>
                  <span>
                    {firstFrame && secondZoneHour(ctx, settings.secondZone, firstFrame, hour)}
                  </span>
                </div>
              )}
              {dates.map((date, d) => {
                const key = slotKey(d, hour);
                const minute = hour * 60;
                const offHours =
                  minute < settings.workingHours.start || minute >= settings.workingHours.end;
                const layout = timedLayouts[d];
                return (
                  <div
                    key={date}
                    role="gridcell"
                    className={styles.slot}
                    data-slot=""
                    data-key={key}
                    data-off-hours={offHours || undefined}
                    data-weekend={isWeekend(date) || undefined}
                    tabIndex={activeKey === key ? 0 : -1}
                    aria-label={
                      starts(layout, hour)
                        ? undefined
                        : t('calendar.slot', {
                            time: hourLabel(ctx, hour),
                            date: fullDayFmt.format(plainDateToUtc(date)),
                          })
                    }
                  >
                    {layout?.segments
                      .filter((s) => Math.min(23, Math.floor(s.startMinute / 60)) === hour)
                      .map((s) => (
                        <TimedItem
                          key={s.entry.id}
                          segment={s}
                          day={d}
                          focusKey={segmentKey(s.entry.id, d)}
                          isFocusStop={activeKey === segmentKey(s.entry.id, d)}
                          isSelected={s.entry.id === selectedId}
                          resizable={
                            onResize !== undefined && !s.continuesAfter && !s.entry.isReadOnly
                          }
                          onOpenEntry={onOpenEntry}
                        />
                      ))}
                    {layout?.overflow
                      .filter((o) => Math.min(23, Math.floor(o.startMinute / 60)) === hour)
                      .map((o) => {
                        const k = `o:${String(d)}:${String(o.startMinute)}`;
                        return (
                          <div
                            key={k}
                            className={styles.more}
                            style={
                              {
                                '--d': d,
                                '--c': o.column,
                                '--n': o.columns,
                                '--top': o.startMinute,
                              } as CSSProperties
                            }
                          >
                            <MoreEntries
                              entries={o.entries}
                              context={describeRange(
                                wallToMs(date, o.startMinute, zone),
                                wallToMs(date, o.endMinute, zone),
                              )}
                              onOpenEntry={onOpenEntry}
                              focusKey={k}
                              isFocusStop={activeKey === k}
                              className={styles.moreButton}
                            />
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          ))}
          <div className={styles.overlay} aria-hidden>
            {todayIndex >= 0 && frames[todayIndex] && (
              <div
                className={styles.nowLine}
                style={
                  {
                    '--d': todayIndex,
                    '--top': frames[todayIndex].wallMinute(now),
                  } as CSSProperties
                }
              />
            )}
            <Preview store={store} />
          </div>
        </div>
      </div>
      <LiveRegion store={store} />
    </>
  );
}

/** True when an item or "+N more" starts in this hour (the cell then has visible content). */
function starts(layout: TimedLayout | undefined, hour: number): boolean {
  const inHour = (minute: number): boolean => Math.min(23, Math.floor(minute / 60)) === hour;
  return (
    layout !== undefined &&
    (layout.segments.some((s) => inHour(s.startMinute)) ||
      layout.overflow.some((o) => inHour(o.startMinute)))
  );
}

function hourLabel(ctx: FormatContext, hour: number): string {
  return dateFormat(ctx, HOUR, 'UTC').format(Date.UTC(2000, 0, 1, hour));
}

function secondZoneHour(
  ctx: FormatContext,
  zone: IanaZone | undefined,
  frame: DayFrame,
  hour: number,
): string {
  if (zone === undefined) return '';
  return dateFormat(ctx, HOUR_MINUTE, zone).format(wallToMs(frame.date, hour * 60, ctx.zone));
}

function zoneLabel(
  ctx: FormatContext,
  zone: IanaZone | undefined,
  frame: DayFrame | undefined,
): string {
  if (zone === undefined || !frame) return '';
  const part = dateFormat(ctx, ZONE_NAME, zone)
    .formatToParts(frame.startMs)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? zone;
}

interface TimedItemProps {
  readonly segment: TimedSegment;
  readonly day: number;
  readonly focusKey: string;
  readonly isFocusStop: boolean;
  readonly isSelected: boolean;
  readonly resizable: boolean;
  readonly onOpenEntry?: ((entry: CalendarEntry) => void) | undefined;
}

/** One positioned block (memoised: drags and focus moves re-render only what changed). */
const TimedItem = memo(function TimedItem({
  segment: s,
  day,
  focusKey,
  isFocusStop,
  isSelected,
  resizable,
  onOpenEntry,
}: TimedItemProps): ReactNode {
  const style = {
    '--d': day,
    '--c': s.column,
    '--s': s.span,
    '--n': s.columns,
    '--top': s.startMinute,
    '--len': s.endMinute - s.startMinute,
  } as CSSProperties;
  return (
    <div className={styles.timed} style={style} data-entry-id={s.entry.id} data-day={day}>
      <EventBlock
        entry={s.entry}
        size={sizeOf(s.endMinute - s.startMinute)}
        continuesBefore={s.continuesBefore}
        continuesAfter={s.continuesAfter}
        isSelected={isSelected}
        focusKey={focusKey}
        tabIndex={isFocusStop ? 0 : -1}
        onPress={onOpenEntry}
      />
      {resizable && <span className={styles.resize} data-resize="" aria-hidden />}
    </div>
  );
});

function Preview({ store }: { readonly store: PreviewStore }): ReactNode {
  const { locale } = useI18n();
  const settings = useCalendarSettings();
  const { preview } = usePreviewState(store);
  if (!preview) return null;
  const top = Math.max(0, Math.min(1440, preview.startMinute));
  const len = Math.max(0, Math.min(1440, preview.endMinute) - top);
  const ctx = { locale, zone: settings.zone, hourCycle: settings.hourCycle };
  const time = dateFormat(ctx, HOUR_MINUTE).formatRange(preview.startMs, preview.endMs);
  return (
    <div
      className={styles.preview}
      data-refused={preview.refused !== undefined || undefined}
      style={{ '--d': preview.day, '--top': top, '--len': len } as CSSProperties}
    >
      <span className={styles.previewLabel}>{preview.refused ?? time}</span>
    </div>
  );
}

function LiveRegion({ store }: { readonly store: PreviewStore }): ReactNode {
  const { announcement } = usePreviewState(store);
  return (
    <div className="synqroy-visually-hidden" aria-live="polite">
      {announcement}
    </div>
  );
}
