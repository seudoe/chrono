import {
  addDays,
  comparePlainDates,
  dateInZone,
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  startOfDay,
  TemporalSchema,
  toZoned,
  validate,
  type IanaZone,
  type Instant,
  type ItemTemporal,
  type PlainDate,
} from '@kalends/core';

export type TemporalShape = ItemTemporal['shape'];

const HOUR_MS = 3_600_000;

/** The local date and `HH:mm` time of `instant` in `zone`. */
export function splitInstant(instant: Instant, zone: IanaZone): { date: PlainDate; time: string } {
  const zdt = toZoned(instant, zone);
  return {
    date: zdt.toPlainDate().toString() as PlainDate,
    time: zdt.toPlainTime().toString().slice(0, 5),
  };
}

export interface Joined {
  readonly instant: Instant;
  /** Set when the wall-clock time fell in a DST gap and was moved forward. */
  readonly adjustedTime?: string | undefined;
}

/** Combines a local date and `HH:mm` time in `zone`; null when they do not form a valid time. */
export function joinLocal(date: PlainDate, time: string, zone: IanaZone): Joined | null {
  const r = localToInstant(`${date}T${time}`, zone);
  if (!r.ok) return null;
  if (r.value.adjusted === 'dst-gap') {
    return { instant: r.value.instant, adjustedTime: splitInstant(r.value.instant, zone).time };
  }
  return { instant: r.value.instant };
}

/** `instant` moved by `ms` milliseconds. */
export function shiftInstant(instant: Instant, ms: number): Instant {
  return instantFromEpochMs(instantToEpochMs(instant) + ms);
}

function at9(date: PlainDate, zone: IanaZone): Instant {
  return joinLocal(date, '09:00', zone)?.instant ?? startOfDay(date, zone);
}

/**
 * Converts `value` to another shape, keeping as much as is meaningful: the start instant or start
 * day, a one-hour default length and a one-day default period. Periods become timed at 09:00 in
 * `zone`.
 */
export function convertShape(
  value: ItemTemporal,
  shape: TemporalShape,
  zone: IanaZone,
): ItemTemporal {
  if (value.shape === shape) return value;
  if (value.shape === 'calendar_period') {
    const start = at9(value.startDate, zone);
    return shape === 'moment'
      ? { shape: 'moment', at: start, zone }
      : {
          shape: 'interval',
          start,
          startZone: zone,
          end: shiftInstant(start, HOUR_MS),
          endZone: zone,
        };
  }
  const start = value.shape === 'moment' ? value.at : value.start;
  const startZone = value.shape === 'moment' ? value.zone : value.startZone;
  if (shape === 'moment') return { shape: 'moment', at: start, zone: startZone };
  if (shape === 'interval') {
    return {
      shape: 'interval',
      start,
      startZone,
      end: shiftInstant(start, HOUR_MS),
      endZone: startZone,
    };
  }
  const startDate = dateInZone(start, startZone);
  let endDate = addDays(startDate, 1);
  if (value.shape === 'interval') {
    const lastDay = addDays(dateInZone(shiftInstant(value.end, -1), value.endZone), 1);
    if (comparePlainDates(lastDay, endDate) > 0) endDate = lastDay;
  }
  return { shape: 'calendar_period', startDate, endDate, granularity: 'day' };
}

export type TemporalIssue =
  | { readonly field: 'end'; readonly key: 'endBeforeStart' | 'zeroDuration' }
  | { readonly field: 'value'; readonly key: 'invalid'; readonly reason: string };

/**
 * Problems that block saving: a reversed or zero-length range (the core schema allows zero-length
 * intervals, but items reject them) and any other schema failure.
 */
export function temporalIssues(value: ItemTemporal): TemporalIssue[] {
  const r = validate(TemporalSchema, value);
  if (r.ok) {
    return value.shape === 'interval' && value.start === value.end
      ? [{ field: 'end', key: 'zeroDuration' }]
      : [];
  }
  const issues = (r.error.details?.issues ?? []) as { path: string; message: string }[];
  return issues.map((i) =>
    i.path === 'end' || i.path === 'endDate'
      ? { field: 'end', key: 'endBeforeStart' }
      : { field: 'value', key: 'invalid', reason: i.message },
  );
}
