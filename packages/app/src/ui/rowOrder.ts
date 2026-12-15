/** The order of items inside a directory: by date, then time, then name. */
import type { PlainDate } from '@kalends/core';
import type { ItemRow } from '../ipc/index.js';

type Dated = Pick<ItemRow, 'title' | 'startMs' | 'startDate'>;

/** The day the person sees an item on. */
export function dayOfRow(
  row: Pick<ItemRow, 'startMs' | 'startDate'>,
  zone: string,
): PlainDate | undefined {
  if (row.startMs === null) return (row.startDate ?? undefined) as PlainDate | undefined;
  // This locale writes dates as YYYY-MM-DD, which compares like the stored all-day dates.
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: zone,
  }).format(row.startMs) as PlainDate;
}

/** Whether an item is over. One that repeats never is. */
export function isPast(
  row: Pick<ItemRow, 'endMs' | 'endDate' | 'recurring'>,
  nowMs: number,
  zone: string,
): boolean {
  if (row.recurring) return false;
  if (row.endMs !== null) return row.endMs < nowMs;
  const today = dayOfRow({ startMs: nowMs, startDate: null }, zone);
  return row.endDate !== null && today !== undefined && row.endDate <= today;
}

/** Orders rows by the day the person sees them on, so all-day and timed items mix correctly. */
export function byDate(zone: string): (a: Dated, b: Dated) => number {
  const day = (r: Dated): string => dayOfRow(r, zone) ?? '9999-99-99';
  return (a, b) =>
    day(a).localeCompare(day(b)) ||
    // Within a day, all-day items come before timed ones.
    (a.startMs ?? -Infinity) - (b.startMs ?? -Infinity) ||
    a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
}
