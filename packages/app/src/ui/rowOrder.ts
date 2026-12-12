/** The order of items inside a directory: by date, then time, then name. */
import type { ItemRow } from '../ipc/index.js';

type Dated = Pick<ItemRow, 'title' | 'startMs' | 'startDate'>;

/** Orders rows by the day the person sees them on, so all-day and timed items mix correctly. */
export function byDate(zone: string): (a: Dated, b: Dated) => number {
  // This locale writes dates as YYYY-MM-DD, which compares like the stored all-day dates.
  const format = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: zone,
  });
  const day = (r: Dated): string =>
    r.startMs === null ? (r.startDate ?? '9999-99-99') : format.format(r.startMs);
  return (a, b) =>
    day(a).localeCompare(day(b)) ||
    // Within a day, all-day items come before timed ones.
    (a.startMs ?? -Infinity) - (b.startMs ?? -Infinity) ||
    a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
}
