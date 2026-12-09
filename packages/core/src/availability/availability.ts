/**
 * Availability (prompt 02 §12): merged busy time and free-slot search.
 */
import type { Item } from '../model/item.js';
import {
  addDays,
  compareInstants,
  dayOfWeek,
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  startOfDay,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '../time/time.js';
import { windowToDates, type Window } from '../time/window.js';

export interface BusyInterval {
  readonly start: Instant;
  readonly end: Instant;
}

export interface BusyOptions {
  /** Count `tentative` items as busy. */
  readonly countTentative?: boolean;
  /** Zone that turns calendar periods into instants (default UTC). */
  readonly zone?: IanaZone;
}

type BusyItem = Pick<Item, 'temporal' | 'availability'>;

/**
 * Merged, sorted busy intervals. Only `busy` and `unavailable` count (and `tentative` on
 * request). Moments have no duration and are skipped. A calendar period counts only when its
 * availability says so (an internship window is `free` by default; chat 2.4).
 */
export function busyIntervals(
  occurrences: readonly BusyItem[],
  opts: BusyOptions = {},
): BusyInterval[] {
  const zone = opts.zone ?? ('UTC' as IanaZone);
  const raw: [number, number][] = [];
  for (const o of occurrences) {
    const a = o.availability;
    if (!(
      a === 'busy' ||
      a === 'unavailable' ||
      (a === 'tentative' && opts.countTentative === true)
    )) {
      continue;
    }
    const t = o.temporal;
    if (t.shape === 'moment') continue;
    if (t.shape === 'interval') raw.push([instantToEpochMs(t.start), instantToEpochMs(t.end)]);
    else {
      raw.push([
        instantToEpochMs(startOfDay(t.startDate, zone)),
        instantToEpochMs(startOfDay(t.endDate, zone)),
      ]);
    }
  }
  raw.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out: [number, number][] = [];
  for (const [s, e] of raw) {
    const last = out[out.length - 1];
    if (last !== undefined && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out.map(([s, e]) => ({ start: instantFromEpochMs(s), end: instantFromEpochMs(e) }));
}

export interface WorkingHours {
  /** `HH:mm`, local. */
  readonly start: string;
  readonly end: string;
  /** ISO weekdays 1 = Monday … 7 = Sunday. Default: every day. */
  readonly days?: readonly number[];
}

export interface FreeSlotOptions {
  /** Shortest slot to return, ms. */
  readonly minDurationMs: number;
  readonly workingHours?: WorkingHours;
  readonly zone: IanaZone;
  /** Slot starts snap up to a multiple of this many minutes (default 15). */
  readonly granularityMinutes?: number;
}

/** Slots of free time inside `window`, outside `busy`, optionally within working hours. */
export function findFreeSlots(
  busy: readonly BusyInterval[],
  window: Window,
  opts: FreeSlotOptions,
): BusyInterval[] {
  const gran = (opts.granularityMinutes ?? 15) * 60_000;
  const wStart = instantToEpochMs(window.start);
  const wEnd = instantToEpochMs(window.end);

  // Allowed spans: the whole window, or each day's working hours.
  let allowed: [number, number][] = [[wStart, wEnd]];
  const wh = opts.workingHours;
  if (wh !== undefined) {
    allowed = [];
    const range = windowToDates(window, opts.zone);
    for (let d: PlainDate = range.startDate; d < range.endDate; d = addDays(d, 1)) {
      if (wh.days !== undefined && !wh.days.includes(dayOfWeek(d))) continue;
      const s = localToInstant(`${d}T${wh.start}`, opts.zone);
      const e = localToInstant(`${d}T${wh.end}`, opts.zone);
      if (!s.ok || !e.ok) continue;
      const lo = Math.max(wStart, instantToEpochMs(s.value.instant));
      const hi = Math.min(wEnd, instantToEpochMs(e.value.instant));
      if (hi > lo) allowed.push([lo, hi]);
    }
  }

  const sortedBusy = [...busy].sort((a, b) => compareInstants(a.start, b.start));
  const out: BusyInterval[] = [];
  for (const [lo, hi] of allowed) {
    let cursor = lo;
    const emit = (from: number, to: number): void => {
      const start = Math.ceil(from / gran) * gran;
      if (to - start >= opts.minDurationMs && to > start) {
        out.push({ start: instantFromEpochMs(start), end: instantFromEpochMs(to) });
      }
    };
    for (const b of sortedBusy) {
      const bs = instantToEpochMs(b.start);
      const be = instantToEpochMs(b.end);
      if (be <= cursor) continue;
      if (bs >= hi) break;
      if (bs > cursor) emit(cursor, bs);
      cursor = Math.max(cursor, be);
      if (cursor >= hi) break;
    }
    if (cursor < hi) emit(cursor, hi);
  }
  return out;
}
