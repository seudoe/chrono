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
 *
 * Performance (budget: a month over 5 000 series < 50 ms, prompt 02 §16): the inner loop works
 * on numbers. Sources return plain start numbers, occurrences are only sorted when something
 * arrived out of order, and conversions shared by every series of one call are memoised.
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
import { createEngine } from './engine.js';
import { parseRRule, type RRule, type RRuleError } from './rrule.js';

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

/** Parsed rules by text: calendars repeat a handful of rule strings across thousands of series. */
const ruleCaches = {
  daily: new Map<string, Result<RRule, RRuleError>>(),
  subDaily: new Map<string, Result<RRule, RRuleError>>(),
};
const RULE_CACHE_SIZE = 1024;

function parseRRuleCached(text: string, allowSubDaily: boolean): Result<RRule, RRuleError> {
  // Keyed by the stored string itself: V8 caches its hash, a concatenated key would be rehashed.
  const cache = allowSubDaily ? ruleCaches.subDaily : ruleCaches.daily;
  let parsed = cache.get(text);
  if (parsed === undefined) {
    parsed = parseRRule(text, allowSubDaily ? { allowSubDaily: true } : {});
    if (cache.size >= RULE_CACHE_SIZE) cache.clear();
    cache.set(text, parsed);
  }
  return parsed;
}

/** A lazy generator of original occurrence starts, increasing. */
interface Source {
  /**
   * The next start (epoch ms, or epoch day for date series), or null when exhausted. Callers
   * never call again after null.
   */
  next(): number | null;
  /** Whether the start last returned by next() was shifted out of a DST gap. */
  readonly gap: boolean;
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
  const engine = createEngine({
    rule,
    dtstart: shape.dateOnly ? shape.start * MS_PER_DAY : utcToLocalMs(shape.zone, shape.start),
    dateOnly: shape.dateOnly,
    skip,
    ...(untilLocal === undefined ? {} : { untilLocal }),
    maxIterations,
  });
  let lastStart = -Infinity;
  let gap = false;
  return {
    get truncated() {
      return engine.truncated;
    },
    get gap() {
      return gap;
    },
    next() {
      for (;;) {
        const local = engine.next();
        if (local === null) return null;
        if (shape.dateOnly) return local / MS_PER_DAY;
        const r = localMsToUtc(shape.zone, local);
        if (untilExact !== undefined && r.epochMs > untilExact) return null;
        // A DST gap can map two local times onto one instant (or an earlier one): keep the first.
        if (r.epochMs <= lastStart) continue;
        lastStart = r.epochMs;
        gap = r.gap;
        return r.epochMs;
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
    gap: false,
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
      return start;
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
  let pending: number | null | undefined; // fetched from `source`, not yet returned
  let last = -Infinity;
  let gap = false;
  return {
    get truncated() {
      return source.truncated;
    },
    get gap() {
      return gap;
    },
    next() {
      for (;;) {
        if (pending === undefined) pending = source.next();
        const fromRule = pending;
        const fromExtra = extra[i];
        let out: number;
        if (fromRule !== null && (fromExtra === undefined || fromRule <= fromExtra)) {
          out = fromRule;
          gap = source.gap; // `source` has not been advanced since `pending` was fetched
          pending = undefined;
        } else if (fromExtra !== undefined) {
          out = fromExtra;
          gap = false;
          i += 1;
        } else {
          return null;
        }
        if (out > last) {
          last = out;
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
      gap: false,
      truncated: false,
      next: () => {
        if (done) return null;
        done = true;
        return shape.start;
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
  const parsed = parseRRuleCached(rec.rrule, opts.allowSubDaily === true);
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

/** The series' temporal moved to `start`; `rid` is `start` already formatted (as ridOf does). */
function temporalAt(
  series: Item,
  shape: SeriesShape,
  start: number,
  rid: Instant | PlainDate,
): ItemTemporal {
  const t = series.temporal;
  switch (t.shape) {
    case 'moment':
      return { ...t, at: rid as Instant };
    case 'interval':
      return {
        ...t,
        start: rid as Instant,
        end: instantFromEpochMs(start + shape.length),
      };
    case 'calendar_period':
      return {
        ...t,
        startDate: rid as PlainDate,
        endDate: formatDate(start + shape.length) as PlainDate,
      };
  }
}

/** [start, end) of a temporal: epoch ms, or epoch days for calendar periods. */
interface Span {
  readonly dateOnly: boolean;
  readonly start: number;
  readonly end: number;
}

function span(t: ItemTemporal): Span {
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

/** Sort key of a start: epoch ms (a date counts from its UTC midnight). */
const keyOf = (dateOnly: boolean, start: number): number => (dateOnly ? start * MS_PER_DAY : start);

interface Range {
  readonly start: number;
  readonly end: number;
}

/** The last window converted: callers expand many series over one window. */
let lastWindow: { window: Window; zone: IanaZone; ms: Range; days?: Range } | undefined;

/** A window in both units. The date form costs a zone conversion, so it is computed on demand. */
class WindowUnits {
  readonly ms: Range;
  readonly #memo: NonNullable<typeof lastWindow>;
  constructor(window: Window, viewerZone: IanaZone) {
    const memo = lastWindow;
    this.#memo =
      memo?.zone === viewerZone &&
      memo.window.start === window.start &&
      memo.window.end === window.end
        ? memo
        : {
            window,
            zone: viewerZone,
            ms: { start: instantToEpochMs(window.start), end: instantToEpochMs(window.end) },
          };
    lastWindow = this.#memo;
    this.ms = this.#memo.ms;
  }
  get days(): Range {
    if (this.#memo.days === undefined) {
      const d = windowToDates(this.#memo.window, this.#memo.zone);
      this.#memo.days = { start: parseDateToDays(d.startDate), end: parseDateToDays(d.endDate) };
    }
    return this.#memo.days;
  }
  overlaps(dateOnly: boolean, start: number, end: number): boolean {
    const win = dateOnly ? this.days : this.ms;
    if (start === end) return win.start <= start && start < win.end; // a moment
    return start < win.end && end > win.start;
  }
}

const NO_EXCEPTIONS: ReadonlyMap<string, RecurrenceException> = new Map();

function exceptionMap(
  series: Item,
  exceptions: readonly RecurrenceException[],
): ReadonlyMap<string, RecurrenceException> {
  if (exceptions.length === 0) return NO_EXCEPTIONS;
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
    const s = src.value.next();
    if (s === null || s > start) return false;
    if (s === start) return true;
  }
}

/**
 * Builds the occurrences of one series. The series is split once, not per occurrence, and the
 * span of the last occurrence built is left in fields instead of a fresh object.
 */
class OccurrenceFactory {
  readonly exMap: ReadonlyMap<string, RecurrenceException>;
  /** The series without `recurrence` / `temporal`, built on first use. */
  #base: Omit<Item, 'recurrence' | 'temporal'> | undefined;
  /** Span of the occurrence last returned by generated(). */
  dateOnly = false;
  start = 0;
  end = 0;

  constructor(
    readonly series: Item,
    readonly shape: SeriesShape,
    exceptions: readonly RecurrenceException[],
  ) {
    this.exMap = exceptionMap(series, exceptions);
  }

  /** The generated occurrence starting at `start` (its override applied), or null if cancelled. */
  generated(start: number, gap: boolean, rid: Instant | PlainDate): Occurrence | null {
    const ex = this.exMap.size === 0 ? undefined : this.exMap.get(rid);
    if (ex?.kind === 'cancelled') return null;
    const moved = ex?.override?.temporal;
    if (moved === undefined) {
      this.dateOnly = this.shape.dateOnly;
      this.start = start;
      this.end = start + this.shape.length;
    } else {
      const s = span(moved);
      this.dateOnly = s.dateOnly;
      this.start = s.start;
      this.end = s.end;
    }
    const item = this.#item(moved ?? temporalAt(this.series, this.shape, start, rid), ex);
    return gap && moved === undefined
      ? {
          seriesId: this.series.id,
          recurrenceId: rid,
          item,
          isException: ex !== undefined,
          adjusted: 'dst-gap',
        }
      : { seriesId: this.series.id, recurrenceId: rid, item, isException: ex !== undefined };
  }

  /** Overrides whose original occurrence was not generated, with their new span. */
  *movedIn(seen: Set<string>): Generator<{ span: Span; occ: Occurrence; start: number }> {
    if (this.series.recurrence === undefined) return;
    for (const [rid, ex] of this.exMap) {
      const moved = ex.kind === 'override' ? ex.override?.temporal : undefined;
      if (seen.has(rid) || moved === undefined) continue;
      yield {
        span: span(moved),
        start: this.shape.dateOnly ? parseDateToDays(rid) : instantToEpochMs(rid as Instant),
        occ: {
          seriesId: this.series.id,
          recurrenceId: rid as Instant | PlainDate,
          item: this.#item(moved, ex),
          isException: true,
        },
      };
    }
  }

  #item(temporal: ItemTemporal, ex: RecurrenceException | undefined): Item {
    if (this.#base === undefined) {
      const { recurrence: _recurrence, temporal: _temporal, ...base } = this.series;
      this.#base = base;
    }
    const item = { ...this.#base, temporal } as Item;
    return ex?.kind === 'override' && ex.override !== undefined
      ? ({ ...item, ...ex.override } as Item)
      : item;
  }
}

/**
 * Collects occurrences, noting whether they arrived in start order. Without exceptions they
 * always do, so sorting (and its allocations) only happens when overrides moved some.
 */
class Collector {
  readonly occs: Occurrence[] = [];
  /** Start keys in arrival order. */
  readonly keys: number[] = [];
  #lastKey = -Infinity;
  #inOrder = true;

  push(key: number, occ: Occurrence): void {
    // Equal keys need the recurrenceId tie-break, so they count as out of order too.
    if (key <= this.#lastKey) this.#inOrder = false;
    this.#lastKey = key;
    this.keys.push(key);
    this.occs.push(occ);
  }

  /** Occurrences by start, ties by recurrenceId (unique within a series, so never equal). */
  sorted(): Occurrence[] {
    if (this.#inOrder) return this.occs;
    return this.occs
      .map((occ) => {
        const s = span(occ.item.temporal);
        return { occ, key: keyOf(s.dateOnly, s.start) };
      })
      .sort((a, b) => a.key - b.key || (a.occ.recurrenceId < b.occ.recurrenceId ? -1 : 1))
      .map((p) => p.occ);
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
  const w = new WindowUnits(window, opts.viewerZone ?? UTC);
  const win = shape.dateOnly ? w.days : w.ms;
  const factory = new OccurrenceFactory(series, shape, exceptions);
  const tracking = factory.exMap.size > 0;
  const seen = new Set<string>();
  const out = new Collector();

  src.seek(win.start - shape.length);
  for (;;) {
    const start = src.next();
    if (start === null || start >= win.end) break;
    const rid = ridOf(shape, start);
    if (tracking) seen.add(rid);
    const occ = factory.generated(start, src.gap, rid);
    if (occ !== null && w.overlaps(factory.dateOnly, factory.start, factory.end)) {
      out.push(keyOf(factory.dateOnly, factory.start), occ);
    }
  }

  // Overrides moved INTO the window from an original start outside it (orphans are ignored).
  for (const m of factory.movedIn(seen)) {
    if (
      w.overlaps(m.span.dateOnly, m.span.start, m.span.end) &&
      generates(series, shape, m.start, opts)
    ) {
      out.push(keyOf(m.span.dateOnly, m.span.start), m.occ);
    }
  }

  return ok({ occurrences: out.sorted(), truncated: src.truncated });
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
  const factory = new OccurrenceFactory(series, shape, exceptions);
  const tracking = factory.exMap.size > 0;
  const seen = new Set<string>();
  const found = new Collector();

  src.seek(shape.dateOnly ? Math.floor(afterMs / MS_PER_DAY) : afterMs);
  for (;;) {
    const start = src.next();
    if (start === null) break;
    // Stop once n found occurrences all start before this one: later ones can't make the cut.
    const rawKey = keyOf(shape.dateOnly, start);
    if (found.keys.filter((k) => k < rawKey).length >= n) break;
    const rid = ridOf(shape, start);
    if (tracking) seen.add(rid);
    const occ = factory.generated(start, src.gap, rid);
    const key = keyOf(factory.dateOnly, factory.start);
    if (occ !== null && key > afterMs) found.push(key, occ);
  }
  for (const m of factory.movedIn(seen)) {
    const key = keyOf(m.span.dateOnly, m.span.start);
    if (key > afterMs && generates(series, shape, m.start, opts)) found.push(key, m.occ);
  }
  return ok(found.sorted().slice(0, n));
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
