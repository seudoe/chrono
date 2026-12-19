import type { PlainDate } from '@synqroy/core';
import { diffDays } from '../dates.js';
import type { CalendarEntry } from '../model.js';

/** One bar in an all-day lane (or a month-grid week row). */
export interface LaneBar {
  readonly entry: CalendarEntry;
  readonly row: number;
  /** Day columns within the range: `startColumn` inclusive, `endColumn` exclusive. */
  readonly startColumn: number;
  readonly endColumn: number;
  /** Continuation arrows: the entry starts before / ends after the range. */
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
}

export interface LaneLayout {
  readonly bars: readonly LaneBar[];
  /** Rows used by the visible bars. */
  readonly rows: number;
  /** Per day column: entries folded into "+N more" (empty when nothing is hidden). */
  readonly hidden: readonly (readonly CalendarEntry[])[];
}

export interface LaneOptions {
  /** Most rows to show; when more are needed, the last row becomes "+N more" per day. */
  readonly maxRows?: number | undefined;
}

/**
 * Row packing for calendar periods and multi-day items over `days` columns starting at
 * `rangeStart` (prompt 03 §5.1). Entries use their dates (`startDate` inclusive, `endDate`
 * exclusive). Earlier starts first, longer first, then all-day before timed and by time; each
 * bar takes the first row free over its columns. Bars are clipped to the range with continuation flags.
 */
export function layoutAllDayLane(
  entries: readonly CalendarEntry[],
  rangeStart: PlainDate,
  days: number,
  options: LaneOptions = {},
): LaneLayout {
  const maxRows = options.maxRows ?? Number.POSITIVE_INFINITY;
  const items = entries
    .map((entry) => {
      const s = diffDays(rangeStart, entry.startDate);
      const e = Math.max(s + 1, diffDays(rangeStart, entry.endDate));
      return { entry, s, e, start: Math.max(0, s), end: Math.min(days, e) };
    })
    .filter((x) => x.start < x.end)
    .sort(
      (a, b) =>
        a.s - b.s ||
        b.e - b.s - (a.e - a.s) ||
        // Same start and length (e.g. single-day items in a month cell): all-day first, then
        // by time.
        (a.entry.kind === b.entry.kind ? 0 : a.entry.kind === 'allDay' ? -1 : 1) ||
        a.entry.startMs - b.entry.startMs ||
        (a.entry.id < b.entry.id ? -1 : 1),
    );

  // rowsUsed[row][column]: occupied.
  const rowsUsed: boolean[][] = [];
  const placed: { item: (typeof items)[number]; row: number }[] = [];
  for (const item of items) {
    let row = 0;
    for (; ; row += 1) {
      const used = (rowsUsed[row] ??= new Array<boolean>(days).fill(false));
      let free = true;
      for (let c = item.start; c < item.end; c += 1) if (used[c]) free = false;
      if (free) {
        for (let c = item.start; c < item.end; c += 1) used[c] = true;
        break;
      }
    }
    placed.push({ item, row });
  }

  const needed = rowsUsed.length;
  const visibleRows = needed > maxRows ? Math.max(0, maxRows - 1) : needed;
  const hidden: CalendarEntry[][] = Array.from({ length: days }, () => []);
  const bars: LaneBar[] = [];
  for (const { item, row } of placed) {
    if (row >= visibleRows) {
      for (let c = item.start; c < item.end; c += 1) hidden[c]?.push(item.entry);
      continue;
    }
    bars.push({
      entry: item.entry,
      row,
      startColumn: item.start,
      endColumn: item.end,
      continuesBefore: item.s < 0,
      continuesAfter: item.e > days,
    });
  }
  return { bars, rows: visibleRows, hidden };
}
