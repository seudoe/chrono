import {
  addDays,
  instantFromEpochMs,
  instantToEpochMs,
  type IanaZone,
  type PlainDate,
  startOfDay,
  toZoned,
} from '@synqroy/core';

const MINUTE = 60_000;

/** A local day in a zone: its instant bounds and wall-clock positions inside it. */
export interface DayFrame {
  readonly date: PlainDate;
  readonly startMs: number;
  /** Exclusive: the next day's start (23 or 25 hours later on DST days). */
  readonly endMs: number;
  /** Minutes past local midnight shown on a 24-hour grid, clamped to [0, 1440]. */
  wallMinute(ms: number): number;
}

const offsetMs = (ms: number, zone: IanaZone): number =>
  toZoned(instantFromEpochMs(ms), zone).offsetNanoseconds / 1e6;

/**
 * The frame of `date` in `zone`. Positions follow the wall clock, so a 10:00 event sits at
 * 10:00 on a DST day too. Offsets are read twice per day; only days with a transition search
 * for it (binary search to the minute).
 */
export function dayFrame(date: PlainDate, zone: IanaZone): DayFrame {
  const startMs = instantToEpochMs(startOfDay(date, zone));
  const endMs = instantToEpochMs(startOfDay(addDays(date, 1), zone));
  const before = offsetMs(startMs, zone);
  const after = offsetMs(endMs - 1, zone);
  let transitionMs = Number.POSITIVE_INFINITY;
  if (before !== after) {
    let lo = startMs;
    let hi = endMs - 1;
    while (hi - lo > MINUTE) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (offsetMs(mid, zone) === before) lo = mid;
      else hi = mid;
    }
    transitionMs = hi;
  }
  const shift = (after - before) / MINUTE;
  return {
    date,
    startMs,
    endMs,
    wallMinute(ms) {
      const elapsed = (ms - startMs) / MINUTE;
      const wall = ms >= transitionMs ? elapsed + shift : elapsed;
      return Math.min(1440, Math.max(0, wall));
    },
  };
}
