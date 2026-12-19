import { instantToEpochMs, localToInstant, type IanaZone, type PlainDate } from '@synqroy/core';
import { type CalendarEntry, timedRange } from './model.js';

/** Epoch ms of a local wall time ("2026-03-10T09:30") in `zone`. */
export function at(local: string, zone: IanaZone): number {
  const r = localToInstant(local, zone);
  if (!r.ok) throw new Error(`bad local time ${local}`);
  return instantToEpochMs(r.value.instant);
}

/** A timed entry from local wall times. */
export function timed(
  id: string,
  start: string,
  end: string,
  zone: IanaZone,
  extra: Partial<CalendarEntry> = {},
): CalendarEntry {
  return {
    id,
    title: id,
    type: 'event',
    ...timedRange(at(start, zone), at(end, zone), zone),
    ...extra,
  };
}

/** An all-day entry over dates (`end` exclusive). */
export function allDay(
  id: string,
  start: string,
  end: string,
  extra: Partial<CalendarEntry> = {},
): CalendarEntry {
  return {
    id,
    title: id,
    type: 'event',
    kind: 'allDay',
    startMs: 0,
    endMs: 0,
    startDate: start as PlainDate,
    endDate: end as PlainDate,
    ...extra,
  };
}
