import type { PlainDate } from '@synqroy/core';
import { dayNumber, fromDayNumber } from './dates.js';
import type { CalendarEntry } from './model.js';

export type ScheduleRow =
  | { readonly kind: 'day'; readonly key: string; readonly date: PlainDate }
  | {
      readonly kind: 'entry';
      readonly key: string;
      readonly date: PlainDate;
      readonly entry: CalendarEntry;
    }
  | { readonly kind: 'empty'; readonly key: string; readonly date: PlainDate };

/**
 * Agenda rows for `days` days from `start` (prompt 03 §5.2): a header per day, then its entries
 * (all-day first, then by start time; a multi-day entry appears on each day it touches). Days
 * without entries are skipped, or shown with an "empty" row when `showEmptyDays`.
 */
export function scheduleRows(
  entries: readonly CalendarEntry[],
  start: PlainDate,
  days: number,
  showEmptyDays: boolean,
): ScheduleRow[] {
  const first = dayNumber(start);
  const byDay: CalendarEntry[][] = Array.from({ length: days }, () => []);
  for (const entry of entries) {
    const s = Math.max(0, dayNumber(entry.startDate) - first);
    const e = Math.min(
      days,
      Math.max(dayNumber(entry.startDate) + 1, dayNumber(entry.endDate)) - first,
    );
    for (let d = s; d < e; d += 1) byDay[d]?.push(entry);
  }
  const rows: ScheduleRow[] = [];
  byDay.forEach((list, d) => {
    if (list.length === 0 && !showEmptyDays) return;
    const date = fromDayNumber(first + d);
    rows.push({ kind: 'day', key: `d:${date}`, date });
    if (list.length === 0) {
      rows.push({ kind: 'empty', key: `n:${date}`, date });
      return;
    }
    list.sort(
      (a, b) =>
        (a.kind === b.kind ? 0 : a.kind === 'allDay' ? -1 : 1) ||
        a.startMs - b.startMs ||
        a.endMs - b.endMs ||
        (a.title < b.title ? -1 : a.title > b.title ? 1 : 0),
    );
    for (const entry of list)
      rows.push({ kind: 'entry', key: `e:${entry.id}@${date}`, date, entry });
  });
  return rows;
}
