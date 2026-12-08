/**
 * Fast UTC-offset lookup per IANA zone, for the recurrence engine's hot path (prompt 02 §15
 * benchmarks). Transitions come from Temporal (`getTimeZoneTransition`), computed lazily in
 * 20-year blocks and cached, then answered by binary search with no allocation.
 *
 * "Local ms" below means a wall-clock time encoded as if it were UTC epoch milliseconds.
 * The DST rules match `resolveLocal` in time.ts: a gap shifts forward (flagged), an ambiguous
 * time takes the earlier instant. Differential tests compare every function here with Temporal.
 */
import { MS_PER_DAY, daysFromCivil } from './civil.js';
import { Temporal } from './temporal.js';

const BLOCK_YEARS = 20;
const MS_PER_YEAR_APPROX = 365.2425 * 86_400_000;
/** Search distance for the offsets on either side of a local time. Larger than any real DST gap. */
const PROBE_MS = 2 * 86_400_000;

interface Block {
  /** Block bounds (epoch ms): [startMs, endMs). */
  readonly startMs: number;
  readonly endMs: number;
  /** Offset (ms) in force at the block start. */
  readonly initialOffset: number;
  /** Transition instants (epoch ms), ascending. */
  readonly at: Float64Array;
  /** Offset (ms) in force from `at[i]` on. */
  readonly offset: Float64Array;
}

const cache = new Map<string, Map<number, Block>>();

/** Offset in force over [from, to). The last few looked up are kept per zone: expansion asks
 * about a series start, then consecutive instants in a window, so most calls skip the search. */
interface Interval {
  readonly from: number;
  readonly to: number;
  readonly offset: number;
}
const RECENT_INTERVALS = 8;
const recentIntervals = new Map<string, Interval[]>();

function blockStartMs(index: number): number {
  return daysFromCivil(index * BLOCK_YEARS, 1, 1) * MS_PER_DAY;
}

function buildBlock(zone: string, index: number): Block {
  const start = blockStartMs(index);
  const end = blockStartMs(index + 1);
  let zdt = Temporal.Instant.fromEpochMilliseconds(start).toZonedDateTimeISO(zone);
  const initialOffset = zdt.offsetNanoseconds / 1e6;
  const at: number[] = [];
  const offset: number[] = [];
  for (;;) {
    const next = zdt.getTimeZoneTransition('next');
    if (next === null || next.epochMilliseconds >= end) break;
    at.push(next.epochMilliseconds);
    offset.push(next.offsetNanoseconds / 1e6);
    zdt = next;
  }
  return {
    startMs: start,
    endMs: end,
    initialOffset,
    at: Float64Array.from(at),
    offset: Float64Array.from(offset),
  };
}

function blockFor(zone: string, epochMs: number): Block {
  const index = Math.floor((1970 + epochMs / MS_PER_YEAR_APPROX) / BLOCK_YEARS);
  // The approximate index can be off by one at block edges: correct it.
  let i = index;
  if (epochMs < blockStartMs(i)) i -= 1;
  else if (epochMs >= blockStartMs(i + 1)) i += 1;
  let blocks = cache.get(zone);
  if (blocks === undefined) {
    blocks = new Map();
    cache.set(zone, blocks);
  }
  let block = blocks.get(i);
  if (block === undefined) {
    block = buildBlock(zone, i);
    blocks.set(i, block);
  }
  return block;
}

/** UTC offset (ms) of `zone` at the instant `epochMs`. */
export function offsetAt(zone: string, epochMs: number): number {
  let recent = recentIntervals.get(zone);
  if (recent === undefined) {
    recent = [];
    recentIntervals.set(zone, recent);
  }
  for (const r of recent) if (r.from <= epochMs && epochMs < r.to) return r.offset;
  const b = blockFor(zone, epochMs);
  let lo = 0;
  let hi = b.at.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((b.at[mid] ?? Infinity) <= epochMs) lo = mid + 1;
    else hi = mid;
  }
  const interval: Interval = {
    from: lo === 0 ? b.startMs : (b.at[lo - 1] ?? b.startMs),
    to: b.at[lo] ?? b.endMs,
    offset: lo === 0 ? b.initialOffset : (b.offset[lo - 1] ?? b.initialOffset),
  };
  if (recent.unshift(interval) > RECENT_INTERVALS) recent.pop();
  return interval.offset;
}

/** Wall-clock time (local ms) in `zone` at the instant `epochMs`. */
export function utcToLocalMs(zone: string, epochMs: number): number {
  return epochMs + offsetAt(zone, epochMs);
}

/** Result of {@link localMsToUtc}. */
export interface LocalMsResolution {
  readonly epochMs: number;
  readonly gap: boolean;
}

/**
 * Converts a wall-clock time to an instant with the RFC 5545 rules: an ambiguous time takes the
 * earlier instant; a time in a gap is shifted forward by the gap and reported with `gap: true`.
 */
export function localMsToUtc(zone: string, localMs: number): LocalMsResolution {
  const before = offsetAt(zone, localMs - PROBE_MS);
  const after = offsetAt(zone, localMs + PROBE_MS);
  const t1 = localMs - before;
  if (before === after) return { epochMs: t1, gap: false };
  const ok1 = offsetAt(zone, t1) === before;
  const t2 = localMs - after;
  const ok2 = offsetAt(zone, t2) === after;
  if (ok1 && ok2) return { epochMs: Math.min(t1, t2), gap: false };
  if (ok1) return { epochMs: t1, gap: false };
  if (ok2) return { epochMs: t2, gap: false };
  // In the gap: the offset before the transition moves the time forward by the gap length.
  return { epochMs: t1, gap: true };
}

/** Drops cached transitions (tests). */
export function clearZoneCache(): void {
  cache.clear();
  recentIntervals.clear();
}
