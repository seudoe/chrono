/**
 * Expansion of recurring items into occurrences (prompt 02 §5.3–5.4, §6).
 *
 * - `rule` series expand on wall-clock time in the item's zone (calendar-period series by date).
 *   A generated local time inside a DST gap shifts forward and the occurrence is flagged
 *   `adjusted: 'dst-gap'`; an ambiguous one takes the earlier instant.
 * - `interval` series add an exact duration in absolute time: `anchor + k·every`.
 * - Exceptions are keyed by the occurrence's ORIGINAL start (`recurrenceId`, decision A18).
 *   Cancelled occurrences still count toward COUNT. Overrides are placed by their NEW time:
 *   an override moved into the window is included even if its original start is outside it,
 *   and one moved out is dropped.
 * - Each occurrence keeps the series' exact duration (an 8-hour event stays 8 hours).
 */
import type { ItemId } from '../ids/ids.js';
import type { Item, ItemTemporal, RecurrenceException } from '../model/item.js';
import { limits } from '../model/limits.js';
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { MS_PER_DAY, formatDate, parseDateToDays } from '../time/civil.js';
import {
  UTC,
  instantFromEpochMs,
  instantToEpochMs,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '../time/time.js';
import { windowToDates, type Window } from '../time/window.js';
import { localMsToUtc, utcToLocalMs } from '../time/zone-rules.js';
import { exactDurationMs } from '../time/duration.js';
import { createEngine, type Engine } from './engine.js';
import { parseRRule, type RRule } from './rrule.js';

export interface Occurrence {
  readonly seriesId: ItemId;
  /** The occurrence's ORIGINAL start: an instant for timed series, a date for date series. */
  readonly recurrenceId: Instant | PlainDate;
  /** The series with this occurrence's time and any override applied (no `recurrence`). */
  readonly item: Item;
  readonly isException: boolean;
  readonly adjusted?: 'dst-gap';
}

export interface ExpandOptions {
  /** Zone used to map the window onto dates for calendar-period items. Default UTC. */
  readonly viewerZone?: IanaZone;
  /** Iteration cap. Default `limits.maxExpansionIterations`. */
  readonly maxIterations?: number;
  /** Allow FREQ=HOURLY / MINUTELY. */
  readonly allowSubDaily?: boolean;
}

export interface Expansion {
  readonly occurrences: Occurrence[];
  /** The iteration cap was reached: there may be more occurrences in the window. */
  readonly truncated: boolean;
}

export type ExpandError = DomainError<'RECURRENCE_INVALID_RULE'>;

/** One generated (original) occurrence, before exceptions. */
interface Raw {
  /** Start: epoch ms (timed) or epoch day (date series). */
  readonly start: number;
  readonly gap: boolean;
}

/** What the generator needs to know about a series. */
interface SeriesShape {
  readonly dateOnly: boolean;
  /** Timed: start epoch ms. Date: start epoch day. */
  readonly start: number;
  /** Timed: exact duration ms. Date: length in days. */
  readonly length: number;
  readonly zone: IanaZone;
}

function shapeOf(item: Item): SeriesShape {
  const t = item.temporal;
  switch (t.shape) {
    case 'moment':
      return { dateOnly: false, start: instantToEpochMs(t.at), length: 0, zone: t.zone };
    case 'interval': {
      const s = instantToEpochMs(t.start);
      return { dateOnly: false, start: s, length: instantToEpochMs(t.end) - s, zone: t.startZone };
    }
    case 'calendar_period': {
      const s = parseDateToDays(t.startDate);
      return { dateOnly: true, start: s, length: parseDateToDays(t.endDate) - s, zone: UTC };
    }
  }
}

/** A lazy generator of original occurrences in increasing start order. */
interface Source {
  /** The next occurrence, or null when exhausted. Callers never call again after null. */
  next(): Raw | null;
  /** Skip to the first occurrence whose start is ≥ `start` (when the rule allows it). */
  seek(start: number): void;
  readonly truncated: boolean;
}

function ruleSource(
  rule: RRule,
  shape: SeriesShape,
  skip: 'omit' | 'backward' | 'forward',
  maxIterations: number,
): Source {
  const toLocal = (start: number): number =>
    shape.dateOnly ? start * MS_PER_DAY : utcToLocalMs(shape.zone, start);
  let untilLocal: number | undefined;
  let untilExact: number | undefined; // timed series: compare instants exactly
  if (rule.until !== undefined) {
    if (shape.dateOnly) {
      untilLocal =
        (rule.until.type === 'date'
          ? parseDateToDays(rule.until.value)
          : Math.floor(instantToEpochMs(rule.until.value) / MS_PER_DAY)) * MS_PER_DAY;
    } else {
      untilExact =
        rule.until.type === 'instant'
          ? instantToEpochMs(rule.until.value)
          : localMsToUtc(shape.zone, (parseDateToDays(rule.until.value) + 1) * MS_PER_DAY).epochMs -
            1;
      // Generous local bound so the engine terminates; the exact check happens below.
      untilLocal = utcToLocalMs(shape.zone, untilExact) + MS_PER_DAY;
    }
  }
  const engine: Engine = createEngine({
    rule,
    dtstart: toLocal(shape.start),
    dateOnly: shape.dateOnly,
    skip,
    ...(untilLocal === undefined ? {} : { untilLocal }),
    maxIterations,
  });
  let lastStart = -Infinity;
  return {
    get truncated() {
      return engine.truncated;
    },
    next() {
      for (;;) {
        const local = engine.next();
        if (local === null) return null;
        if (shape.dateOnly) return { start: local / MS_PER_DAY, gap: false };
        const r = localMsToUtc(shape.zone, local);
        if (untilExact !== undefined && r.epochMs > untilExact) return null;
        // A DST gap can map two local times onto one instant (or an earlier one): keep the first.
        if (r.epochMs <= lastStart) continue;
        lastStart = r.epochMs;
        return { start: r.epochMs, gap: r.gap };
      }
    },
    seek(start) {
      engine.seek(
        shape.dateOnly ? start * MS_PER_DAY : utcToLocalMs(shape.zone, start) - MS_PER_DAY,
      );
    },
  };
}

function intervalSource(
  every: number,
  count: number | undefined,
  until: number | undefined,
  shape: SeriesShape,
  maxIterations: number,
): Source {
  let k = 0;
  let truncated = false;
  let budget = maxIterations;
  return {
    get truncated() {
      return truncated;
    },
    next() {
      if (count !== undefined && k >= count) return null;
      if (budget-- <= 0) {
        truncated = true;
        return null;
      }
      const start = shape.start + k * every;
      if (until !== undefined && start > until) return null;
      k += 1;
      return { start, gap: false };
    },
    seek(start) {
      if (count !== undefined) return; // keeps k exact; the caller filters
      k = Math.max(k, Math.ceil((start - shape.start) / every));
    },
  };
}

/** Merges the rule source with RDATEs (sorted, de-duplicated). RDATEs don't count toward COUNT. */
function withRDates(source: Source, rdates: readonly number[]): Source {
  const extra = [...new Set(rdates)].sort((a, b) => a - b);
  let i = 0;
  let pending: Raw | null | undefined;
  let last = -Infinity;
  return {
    get truncated() {
      return source.truncated;
    },
    next() {
      for (;;) {
        if (pending === undefined) pending = source.next();
        const fromRule = pending;
        const fromExtra = extra[i];
        let out: Raw | null;
        if (fromRule === null && fromExtra === undefined) return null;
        if (fromExtra !== undefined && (fromRule === null || fromExtra < fromRule.start)) {
          out = { start: fromExtra, gap: false };
          i += 1;
        } else {
          out = fromRule;
          pending = undefined;
        }
        if (out !== null && out.start > last) {
          last = out.start;
          return out;
        }
      }
    },
    seek(start) {
      source.seek(start);
      const firstAtOrAfter = extra.findIndex((x) => x >= start);
      i = Math.max(i, firstAtOrAfter === -1 ? extra.length : firstAtOrAfter);
    },
  };
}

function buildSource(
  series: Item,
  shape: SeriesShape,
  opts: ExpandOptions,
): Result<Source, ExpandError> {
  const rec = series.recurrence;
  const maxIterations = opts.maxIterations ?? limits.maxExpansionIterations;
  if (rec === undefined) {
    let done = false;
    return ok({
      truncated: false,
      next: () => {
        if (done) return null;
        done = true;
        return { start: shape.start, gap: false };
      },
      seek: () => undefined,
    });
  }
  if (rec.kind === 'interval') {
    if (shape.dateOnly) {
      return err(domainError('RECURRENCE_INVALID_RULE', 'Interval recurrence needs a timed item.'));
    }
    const every = exactDurationMs(rec.every);
    if (every < limits.minIntervalRecurrenceMs) {
      return err(
        domainError('RECURRENCE_INVALID_RULE', 'Interval recurrence must be at least 15 minutes.'),
      );
    }
    return ok(
      intervalSource(
        every,
        rec.count,
        rec.until === undefined ? undefined : instantToEpochMs(rec.until),
        shape,
        maxIterations,
      ),
    );
  }
  const parsed = parseRRule(rec.rrule, opts.allowSubDaily === true ? { allowSubDaily: true } : {});
  if (!parsed.ok) return parsed;
  const rule = parsed.value;
  if (
    shape.dateOnly &&
    (rule.byHour !== undefined ||
      rule.byMinute !== undefined ||
      rule.freq === 'HOURLY' ||
      rule.freq === 'MINUTELY')
  ) {
    return err(
      domainError('RECURRENCE_INVALID_RULE', 'Date series cannot recur by hour or minute.'),
    );
  }
  const rdates = (rec.rdates ?? []).flatMap((r) => {
    const isDate = r.length === 10;
    if (shape.dateOnly)
      return [
        isDate ? parseDateToDays(r) : Math.floor(instantToEpochMs(r as Instant) / MS_PER_DAY),
      ];
    return isDate ? [] : [instantToEpochMs(r as Instant)];
  });
  const source = ruleSource(rule, shape, rec.skip ?? 'omit', maxIterations);
  return ok(rdates.length > 0 ? withRDates(source, rdates) : source);
}

const ridOf = (shape: SeriesShape, start: number): Instant | PlainDate =>
  shape.dateOnly ? (formatDate(start) as PlainDate) : instantFromEpochMs(start);

function temporalAt(series: Item, shape: SeriesShape, start: number): ItemTemporal {
  const t = series.temporal;
  switch (t.shape) {
    case 'moment':
      return { ...t, at: instantFromEpochMs(start) };
    case 'interval':
      return {
        ...t,
        start: instantFromEpochMs(start),
        end: instantFromEpochMs(start + shape.length),
      };
    case 'calendar_period':
      return {
        ...t,
        startDate: formatDate(start) as PlainDate,
        endDate: formatDate(start + shape.length) as PlainDate,
      };
  }
}

/** [start, end) of a temporal in the window's units (epoch ms, or epoch days for periods). */
function span(t: ItemTemporal): { dateOnly: boolean; start: number; end: number } {
  switch (t.shape) {
    case 'moment': {
      const at = instantToEpochMs(t.at);
      return { dateOnly: false, start: at, end: at };
    }
    case 'interval':
      return { dateOnly: false, start: instantToEpochMs(t.start), end: instantToEpochMs(t.end) };
    case 'calendar_period':
      return {
        dateOnly: true,
        start: parseDateToDays(t.startDate),
        end: parseDateToDays(t.endDate),
      };
  }
}

interface WindowUnits {
  readonly ms: { start: number; end: number };
  readonly days: { start: number; end: number };
}

function overlaps(t: ItemTemporal, w: WindowUnits): boolean {
  const s = span(t);
  const win = s.dateOnly ? w.days : w.ms;
  if (s.start === s.end) return win.start <= s.start && s.start < win.end; // a moment
  return s.start < win.end && s.end > win.start;
}

function occurrenceItem(
  series: Item,
  temporal: ItemTemporal,
  exception: RecurrenceException | undefined,
): Item {
  const { recurrence: _recurrence, ...rest } = series;
  const base: Item = { ...rest, temporal };
  if (exception?.kind !== 'override' || exception.override === undefined) return base;
  return { ...base, ...exception.override } as Item;
}

function exceptionMap(
  series: Item,
  exceptions: readonly RecurrenceException[],
): Map<string, RecurrenceException> {
  const map = new Map<string, RecurrenceException>();
  for (const e of exceptions) if (e.seriesId === series.id) map.set(e.recurrenceId, e);
  return map;
}

/** Does the series generate an occurrence with this original start? */
function generates(series: Item, shape: SeriesShape, start: number, opts: ExpandOptions): boolean {
  const src = buildSource(series, shape, opts);
  if (!src.ok) return false;
  src.value.seek(start);
  for (;;) {
    const raw = src.value.next();
    if (raw === null || raw.start > start) return false;
    if (raw.start === start) return true;
  }
}

/**
 * Expands a series into the occurrences overlapping `window`. Non-recurring items expand to
 * themselves. Errors: `RECURRENCE_INVALID_RULE`.
 */
export function expand(
  series: Item,
  exceptions: readonly RecurrenceException[],
  window: Window,
  opts: ExpandOptions = {},
): Result<Expansion, ExpandError> {
  const shape = shapeOf(series);
  const srcResult = buildSource(series, shape, opts);
  if (!srcResult.ok) return srcResult;
  const src = srcResult.value;
  const dates = windowToDates(window, opts.viewerZone ?? UTC);
  const w: WindowUnits = {
    ms: { start: instantToEpochMs(window.start), end: instantToEpochMs(window.end) },
    days: { start: parseDateToDays(dates.startDate), end: parseDateToDays(dates.endDate) },
  };
  const win = shape.dateOnly ? w.days : w.ms;
  const exMap = exceptionMap(series, exceptions);
  const seen = new Set<string>();
  const out: Occurrence[] = [];

  src.seek(win.start - shape.length);
  for (;;) {
    const raw = src.next();
    if (raw === null || raw.start >= win.end) break;
    const rid = ridOf(shape, raw.start);
    const ex = exMap.get(rid);
    seen.add(rid);
    if (ex?.kind === 'cancelled') continue;
    const temporal = ex?.override?.temporal ?? temporalAt(series, shape, raw.start);
    if (!overlaps(temporal, w)) continue;
    out.push({
      seriesId: series.id,
      recurrenceId: rid,
      item: occurrenceItem(series, temporal, ex),
      isException: ex !== undefined,
      ...(raw.gap && ex?.override?.temporal === undefined ? { adjusted: 'dst-gap' as const } : {}),
    });
  }

  // Overrides moved INTO the window from an original start outside it.
  if (series.recurrence !== undefined) {
    for (const [rid, ex] of exMap) {
      if (seen.has(rid) || ex.kind !== 'override' || ex.override?.temporal === undefined) continue;
      if (!overlaps(ex.override.temporal, w)) continue;
      const start = shape.dateOnly ? parseDateToDays(rid) : instantToEpochMs(rid as Instant);
      if (!generates(series, shape, start, opts)) continue; // orphaned override
      out.push({
        seriesId: series.id,
        recurrenceId: rid as Instant | PlainDate,
        item: occurrenceItem(series, ex.override.temporal, ex),
        isException: true,
      });
    }
  }

  out.sort((a, b) => compareOccurrences(a, b));
  return ok({ occurrences: out, truncated: src.truncated });
}

function compareOccurrences(a: Occurrence, b: Occurrence): number {
  const sa = span(a.item.temporal);
  const sb = span(b.item.temporal);
  const ka = sa.dateOnly ? sa.start * MS_PER_DAY : sa.start;
  const kb = sb.dateOnly ? sb.start * MS_PER_DAY : sb.start;
  // recurrenceIds are unique within a series, so a tie on start never ends in equality.
  return ka - kb || (a.recurrenceId < b.recurrenceId ? -1 : 1);
}

/**
 * The next `n` occurrences that START strictly after `after` (exceptions applied, cancelled ones
 * skipped). Errors: `RECURRENCE_INVALID_RULE`.
 */
export function nextOccurrences(
  series: Item,
  exceptions: readonly RecurrenceException[],
  after: Instant,
  n: number,
  opts: ExpandOptions = {},
): Result<Occurrence[], ExpandError> {
  if (n <= 0) return ok([]);
  const shape = shapeOf(series);
  const srcResult = buildSource(series, shape, opts);
  if (!srcResult.ok) return srcResult;
  const src = srcResult.value;
  const afterMs = instantToEpochMs(after);
  const startKey = (t: ItemTemporal): number => {
    const s = span(t);
    return s.dateOnly ? s.start * MS_PER_DAY : s.start;
  };
  const exMap = exceptionMap(series, exceptions);
  const seen = new Set<string>();
  const found: Occurrence[] = [];

  src.seek(shape.dateOnly ? Math.floor(afterMs / MS_PER_DAY) : afterMs);
  for (;;) {
    const raw = src.next();
    if (raw === null) break;
    const rawKey = shape.dateOnly ? raw.start * MS_PER_DAY : raw.start;
    // Stop once n found occurrences all start before this one: later ones can't make the cut.
    if (found.filter((o) => startKey(o.item.temporal) < rawKey).length >= n) break;
    const rid = ridOf(shape, raw.start);
    const ex = exMap.get(rid);
    seen.add(rid);
    if (ex?.kind === 'cancelled') continue;
    const temporal = ex?.override?.temporal ?? temporalAt(series, shape, raw.start);
    if (startKey(temporal) <= afterMs) continue;
    found.push({
      seriesId: series.id,
      recurrenceId: rid,
      item: occurrenceItem(series, temporal, ex),
      isException: ex !== undefined,
      ...(raw.gap && ex?.override?.temporal === undefined ? { adjusted: 'dst-gap' as const } : {}),
    });
  }
  if (series.recurrence !== undefined) {
    for (const [rid, ex] of exMap) {
      if (seen.has(rid) || ex.kind !== 'override' || ex.override?.temporal === undefined) continue;
      if (startKey(ex.override.temporal) <= afterMs) continue;
      const start = shape.dateOnly ? parseDateToDays(rid) : instantToEpochMs(rid as Instant);
      if (!generates(series, shape, start, opts)) continue;
      found.push({
        seriesId: series.id,
        recurrenceId: rid as Instant | PlainDate,
        item: occurrenceItem(series, ex.override.temporal, ex),
        isException: true,
      });
    }
  }
  return ok(found.sort(compareOccurrences).slice(0, n));
}

/**
 * True when the series generates an occurrence whose ORIGINAL start is `recurrenceId`
 * (used to detect orphaned overrides).
 */
export function isOccurrenceOf(
  series: Item,
  recurrenceId: Instant | PlainDate,
  opts: ExpandOptions = {},
): boolean {
  const shape = shapeOf(series);
  const start = shape.dateOnly
    ? recurrenceId.length === 10
      ? parseDateToDays(recurrenceId)
      : NaN
    : recurrenceId.length === 10
      ? NaN
      : instantToEpochMs(recurrenceId as Instant);
  return Number.isFinite(start) && generates(series, shape, start, opts);
}
