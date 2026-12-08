/**
 * The RRULE expansion engine: generates occurrence start times as **local milliseconds** (a
 * wall-clock time encoded as if UTC) in strictly increasing order. Zone conversion, exceptions
 * and windows are applied by `expand.ts`.
 *
 * Algorithm (the dateutil/libical family): step through periods (year, month, week, day, hour or
 * minute, every INTERVAL), build the period's candidate days by filtering with the BY* parts,
 * cross them with the time set, apply BYSETPOS, then emit candidates after DTSTART until COUNT
 * or UNTIL. All calendar math is integer epoch-day arithmetic (time/civil.ts): no allocation per
 * candidate day.
 *
 * Decisions (decision log N10–N12):
 * - DTSTART is always the first occurrence and counts toward COUNT, even if it does not match
 *   the rule (RFC 5545 §3.3.10 "COUNT"; the unsynchronised case is undefined in RFC 5545).
 * - Missing BYxxx parts default from DTSTART exactly as in RFC 5545 / dateutil.
 * - BYDAY lists are a union: `MO,1TU` = every Monday plus the first Tuesday.
 * - SKIP (RFC 7529) applies to positive month days that don't exist in a month (31st, Feb 29):
 *   `omit` drops them, `backward` uses the month's last day, `forward` the next month's first day.
 *   Adjusted days still pass the BYDAY / BYYEARDAY / BYWEEKNO limits. Duplicates are dropped.
 */
import {
  MS_PER_DAY,
  civilFromDays,
  daysFromCivil,
  daysInMonth,
  daysInYear,
  weekdayOf,
} from '../time/civil.js';
import { weekdayIndex, type RRule } from './rrule.js';

export type Skip = 'omit' | 'backward' | 'forward';

export interface EngineInput {
  readonly rule: RRule;
  /** DTSTART as local ms. For date series: epoch day × MS_PER_DAY. */
  readonly dtstart: number;
  /** Date series: times are ignored and every candidate is midnight. */
  readonly dateOnly: boolean;
  readonly skip: Skip;
  /** UNTIL as local ms bound (inclusive), already converted by the caller; undefined = none. */
  readonly untilLocal?: number;
  /** Iteration budget (candidate days scanned + periods stepped). */
  readonly maxIterations: number;
}

export interface Engine {
  /** Next occurrence start in local ms, or `null` when the series ended or the budget ran out. */
  next(): number | null;
  /** True once the iteration budget was exhausted (the series may continue). */
  readonly truncated: boolean;
  /**
   * Skips ahead so the next value is the first occurrence ≥ `localMs`, without generating the
   * ones before it. Only valid when the rule has no COUNT (COUNT needs every earlier occurrence);
   * otherwise it is a no-op and the caller filters.
   */
  seek(localMs: number): void;
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;

interface Plan {
  readonly byMonth: readonly number[] | undefined;
  readonly byWeekNo: readonly number[] | undefined;
  readonly byYearDay: readonly number[] | undefined;
  readonly byMonthDay: readonly number[] | undefined;
  /** Plain weekdays (ISO 1..7). */
  readonly weekdays: readonly number[];
  /** Ordinal weekdays [isoWeekday, ordinal]. */
  readonly nthWeekdays: readonly (readonly [number, number])[];
  readonly hasByDay: boolean;
  readonly hours: readonly number[];
  readonly minutes: readonly number[];
  readonly second: number;
  /** Ordinals are counted within the month (MONTHLY, or YEARLY with BYMONTH). */
  readonly nthInMonth: boolean;
}

function makePlan(rule: RRule, dtstart: number, dateOnly: boolean): Plan {
  const day0 = Math.floor(dtstart / MS_PER_DAY);
  const tod = dtstart - day0 * MS_PER_DAY;
  const c0 = civilFromDays(day0);
  let byMonth = rule.byMonth;
  let byMonthDay = rule.byMonthDay;
  let weekdays = (rule.byDay ?? []).flatMap((d) =>
    d.ordinal === undefined ? [weekdayIndex(d.weekday)] : [],
  );
  const nthWeekdays = (rule.byDay ?? []).flatMap((d) =>
    d.ordinal === undefined ? [] : [[weekdayIndex(d.weekday), d.ordinal] as const],
  );

  // RFC 5545 defaults from DTSTART when no day-selecting part is given.
  if (
    rule.byWeekNo === undefined &&
    rule.byYearDay === undefined &&
    byMonthDay === undefined &&
    rule.byDay === undefined
  ) {
    if (rule.freq === 'YEARLY') {
      byMonth ??= [c0.m];
      byMonthDay = [c0.d];
    } else if (rule.freq === 'MONTHLY') {
      byMonthDay = [c0.d];
    } else if (rule.freq === 'WEEKLY') {
      weekdays = [weekdayOf(day0)];
    }
  }

  const subDaily = rule.freq === 'HOURLY' || rule.freq === 'MINUTELY';
  return {
    byMonth,
    byWeekNo: rule.byWeekNo,
    byYearDay: rule.byYearDay,
    byMonthDay,
    weekdays,
    nthWeekdays,
    hasByDay: rule.byDay !== undefined && rule.byDay.length > 0,
    hours: dateOnly
      ? [0]
      : subDaily
        ? (rule.byHour ?? [])
        : (rule.byHour ?? [Math.floor(tod / MS_PER_HOUR)]),
    minutes: dateOnly
      ? [0]
      : rule.freq === 'MINUTELY'
        ? (rule.byMinute ?? [])
        : (rule.byMinute ?? [Math.floor((tod % MS_PER_HOUR) / MS_PER_MINUTE)]),
    second: dateOnly ? 0 : tod % MS_PER_MINUTE,
    nthInMonth: rule.freq === 'MONTHLY' || (rule.freq === 'YEARLY' && rule.byMonth !== undefined),
  };
}

/** Start day of week 1 of `year` for the given WKST (week 1 has ≥ 4 days in the year). */
function week1Start(year: number, wkst: number): number {
  const jan1 = daysFromCivil(year, 1, 1);
  const back = (weekdayOf(jan1) - wkst + 7) % 7;
  const start = jan1 - back;
  return 7 - back >= 4 ? start : start + 7;
}

function weekNoMatches(day: number, year: number, wkst: number, list: readonly number[]): boolean {
  let wy = year;
  let start = week1Start(wy, wkst);
  if (day < start) {
    wy -= 1;
    start = week1Start(wy, wkst);
  } else {
    const nextStart = week1Start(wy + 1, wkst);
    if (day >= nextStart) {
      wy += 1;
      start = nextStart;
    }
  }
  const weeks = (week1Start(wy + 1, wkst) - start) / 7;
  const n = Math.floor((day - start) / 7) + 1;
  return list.includes(n) || list.includes(n - weeks - 1);
}

/** The day filter for limits other than BYMONTH / BYMONTHDAY (shared with SKIP-adjusted days). */
function passesDayLimits(
  p: Plan,
  rule: RRule,
  day: number,
  y: number,
  m: number,
  d: number,
): boolean {
  if (p.byWeekNo !== undefined && !weekNoMatches(day, y, weekdayIndex(rule.wkst), p.byWeekNo))
    return false;
  if (p.byYearDay !== undefined) {
    const yd = day - daysFromCivil(y, 1, 1) + 1;
    if (!p.byYearDay.includes(yd) && !p.byYearDay.includes(yd - daysInYear(y) - 1)) return false;
  }
  if (p.hasByDay || p.weekdays.length > 0) {
    const wd = weekdayOf(day);
    let hit = p.weekdays.includes(wd);
    if (!hit && p.nthWeekdays.length > 0) {
      let pos: number;
      let neg: number;
      if (p.nthInMonth) {
        const dim = daysInMonth(y, m);
        pos = Math.floor((d - 1) / 7) + 1;
        neg = -(Math.floor((dim - d) / 7) + 1);
      } else {
        const yd = day - daysFromCivil(y, 1, 1) + 1;
        pos = Math.floor((yd - 1) / 7) + 1;
        neg = -(Math.floor((daysInYear(y) - yd) / 7) + 1);
      }
      hit = p.nthWeekdays.some(([w, n]) => w === wd && (n === pos || n === neg));
    }
    if (!hit) return false;
  }
  return true;
}

function dayMatches(p: Plan, rule: RRule, day: number): boolean {
  const { y, m, d } = civilFromDays(day);
  if (p.byMonth !== undefined && !p.byMonth.includes(m)) return false;
  if (p.byMonthDay !== undefined) {
    const dim = daysInMonth(y, m);
    if (!p.byMonthDay.includes(d) && !p.byMonthDay.includes(d - dim - 1)) return false;
  }
  return passesDayLimits(p, rule, day, y, m, d);
}

/** Day offsets from the week start, sorted, when only plain weekdays limit a WEEKLY rule. */
function plainWeekOffsets(plan: Plan, wkst: number): readonly number[] | undefined {
  if (
    plan.byMonth !== undefined ||
    plan.byMonthDay !== undefined ||
    plan.byYearDay !== undefined ||
    plan.byWeekNo !== undefined ||
    plan.nthWeekdays.length > 0
  ) {
    return undefined;
  }
  return [...new Set(plan.weekdays.map((wd) => (wd - wkst + 7) % 7))].sort((a, b) => a - b);
}

/**
 * The engine as a class: per-series state lives in fields and the logic on the prototype, so
 * creating one (once per series per expansion) allocates no closures.
 */
class RuleEngine implements Engine {
  readonly #rule: RRule;
  readonly #plan: Plan;
  readonly #dtstart: number;
  readonly #skip: Skip;
  readonly #untilLocal: number | undefined;
  readonly #day0: number;
  readonly #y0: number;
  readonly #m0: number;
  readonly #weekStart0: number;
  readonly #weekOffsets: readonly number[] | undefined;
  readonly #hour0: number;
  readonly #minute0: number;
  /** Times of day (ms) for day-or-longer periods, sorted. */
  readonly #times: readonly number[];

  #periodIndex = 0;
  #buffer: readonly number[] = [];
  #bufferPos = 0;
  #emitted = 0;
  #last = -Infinity;
  #dtstartPending = true;
  #done = false;
  #truncated = false;
  #budget: number;

  constructor(input: EngineInput) {
    const { rule, dtstart, dateOnly } = input;
    this.#rule = rule;
    this.#plan = makePlan(rule, dtstart, dateOnly);
    this.#dtstart = dtstart;
    this.#skip = input.skip;
    this.#untilLocal = input.untilLocal;
    this.#budget = input.maxIterations;
    this.#day0 = Math.floor(dtstart / MS_PER_DAY);
    const c0 = civilFromDays(this.#day0);
    this.#y0 = c0.y;
    this.#m0 = c0.m;
    const wkst = weekdayIndex(rule.wkst);
    this.#weekStart0 = this.#day0 - ((weekdayOf(this.#day0) - wkst + 7) % 7);
    this.#weekOffsets = plainWeekOffsets(this.#plan, wkst);
    this.#hour0 = Math.floor(dtstart / MS_PER_HOUR);
    this.#minute0 = Math.floor(dtstart / MS_PER_MINUTE);
    const times: number[] = [];
    for (const h of this.#plan.hours) {
      for (const mi of this.#plan.minutes) {
        times.push(h * MS_PER_HOUR + mi * MS_PER_MINUTE + this.#plan.second);
      }
    }
    this.#times = times.sort((a, b) => a - b);
  }

  get truncated(): boolean {
    return this.#truncated;
  }

  next(): number | null {
    if (this.#dtstartPending) {
      this.#dtstartPending = false;
      return this.#accept(this.#dtstart);
    }
    for (;;) {
      if (this.#done) return null;
      this.#fill();
      // #fill() only leaves the buffer exhausted when done.
      if (this.#bufferPos >= this.#buffer.length) return null;
      const v = this.#buffer[this.#bufferPos];
      this.#bufferPos += 1;
      if (v === undefined || v <= this.#last || v < this.#dtstart) continue;
      return this.#accept(v);
    }
  }

  seek(localMs: number): void {
    const rule = this.#rule;
    if (rule.count !== undefined || localMs <= this.#dtstart) return;
    this.#dtstartPending = false;
    this.#last = Math.max(this.#last, this.#dtstart);
    const day = Math.floor(localMs / MS_PER_DAY);
    let k = 0;
    switch (rule.freq) {
      case 'YEARLY':
        k = Math.floor((civilFromDays(day).y - this.#y0) / rule.interval);
        break;
      case 'MONTHLY': {
        const c = civilFromDays(day);
        k = Math.floor((c.y * 12 + c.m - (this.#y0 * 12 + this.#m0)) / rule.interval);
        break;
      }
      case 'WEEKLY':
        k = Math.floor((day - this.#weekStart0) / (7 * rule.interval));
        break;
      case 'DAILY':
        k = Math.floor((day - this.#day0) / rule.interval);
        break;
      case 'HOURLY':
        k = Math.floor((Math.floor(localMs / MS_PER_HOUR) - this.#hour0) / rule.interval);
        break;
      case 'MINUTELY':
        k = Math.floor((Math.floor(localMs / MS_PER_MINUTE) - this.#minute0) / rule.interval);
        break;
    }
    // SKIP=forward can push a day into the next period: start one period earlier.
    if (this.#skip === 'forward') k -= 1;
    if (k > this.#periodIndex) {
      this.#periodIndex = k;
      this.#buffer = [];
      this.#bufferPos = 0;
    }
    this.#last = Math.max(this.#last, localMs - 1);
  }

  #spend(n: number): boolean {
    this.#budget -= n;
    if (this.#budget < 0) {
      this.#truncated = true;
      this.#done = true;
      return false;
    }
    return true;
  }

  #accept(v: number): number | null {
    if (this.#untilLocal !== undefined && v > this.#untilLocal) {
      this.#done = true;
      return null;
    }
    this.#emitted += 1;
    this.#last = v;
    if (this.#rule.count !== undefined && this.#emitted >= this.#rule.count) this.#done = true;
    return v;
  }

  #fill(): void {
    while (!this.#done && this.#bufferPos >= this.#buffer.length) {
      if (!this.#spend(1)) return;
      this.#buffer = this.#periodCandidates();
      this.#bufferPos = 0;
      this.#periodIndex += 1;
      // A period that starts after UNTIL ends the series.
      if (
        this.#untilLocal !== undefined &&
        this.#buffer.length === 0 &&
        this.#periodStartBeyond(this.#untilLocal)
      ) {
        this.#done = true;
      }
    }
  }

  /** Does the current period start after `until`? (Ends rules whose periods stop matching.) */
  #periodStartBeyond(until: number): boolean {
    const rule = this.#rule;
    const k = this.#periodIndex * rule.interval;
    switch (rule.freq) {
      case 'DAILY':
        return (this.#day0 + k) * MS_PER_DAY > until;
      case 'WEEKLY':
        return (this.#weekStart0 + 7 * k) * MS_PER_DAY > until;
      case 'MONTHLY': {
        const mi = this.#y0 * 12 + (this.#m0 - 1) + k;
        return daysFromCivil(Math.floor(mi / 12), (mi % 12) + 1, 1) * MS_PER_DAY > until;
      }
      case 'YEARLY':
        return daysFromCivil(this.#y0 + k, 1, 1) * MS_PER_DAY > until;
      case 'HOURLY':
        return (this.#hour0 + k) * MS_PER_HOUR > until;
      case 'MINUTELY':
        return (this.#minute0 + k) * MS_PER_MINUTE > until;
    }
  }

  /** Candidate datetimes (local ms) of the current period, BYSETPOS applied. */
  #periodCandidates(): number[] {
    const rule = this.#rule;
    const plan = this.#plan;
    let out: number[] = [];
    const days = this.#periodDays();
    if (rule.freq === 'HOURLY' || rule.freq === 'MINUTELY') {
      if (days.length === 0) return out;
      const unit = rule.freq === 'HOURLY' ? MS_PER_HOUR : MS_PER_MINUTE;
      const start =
        ((rule.freq === 'HOURLY' ? this.#hour0 : this.#minute0) +
          this.#periodIndex * rule.interval) *
        unit;
      const h = Math.floor((start % MS_PER_DAY) / MS_PER_HOUR);
      if (rule.byHour !== undefined && !rule.byHour.includes(h)) return out;
      if (rule.freq === 'HOURLY') {
        const mins = rule.byMinute ?? [Math.floor((this.#dtstart % MS_PER_HOUR) / MS_PER_MINUTE)];
        out = mins.map((mi) => start + mi * MS_PER_MINUTE + plan.second);
      } else {
        const mi = Math.floor((start % MS_PER_HOUR) / MS_PER_MINUTE);
        if (rule.byMinute !== undefined && !rule.byMinute.includes(mi)) return out;
        out = [start + plan.second];
      }
    } else {
      for (const day of days) for (const t of this.#times) out.push(day * MS_PER_DAY + t);
    }
    if (rule.bySetPos !== undefined && out.length > 0) {
      const picked = new Set<number>();
      for (const pos of rule.bySetPos) {
        const v = pos > 0 ? out[pos - 1] : out[out.length + pos];
        if (v !== undefined) picked.add(v);
      }
      out = [...picked].sort((a, b) => a - b);
    }
    return out;
  }

  /** Candidate days of the current period, sorted and unique. */
  #periodDays(): number[] {
    const rule = this.#rule;
    const days: number[] = [];
    const k = this.#periodIndex * rule.interval;
    switch (rule.freq) {
      case 'YEARLY': {
        const y = this.#y0 + k;
        for (const m of this.#plan.byMonth ?? ALL_MONTHS) {
          this.#scanMonth(days, y, m);
          this.#addSkipped(days, y, m);
        }
        break;
      }
      case 'MONTHLY': {
        const mi = this.#y0 * 12 + (this.#m0 - 1) + k;
        const y = Math.floor(mi / 12);
        const m = (mi % 12) + 1;
        this.#scanMonth(days, y, m);
        this.#addSkipped(days, y, m);
        break;
      }
      case 'WEEKLY': {
        const start = this.#weekStart0 + 7 * k;
        if (this.#weekOffsets === undefined) {
          this.#scan(days, start, start + 7);
          break;
        }
        // Only plain weekdays limit the week: place them directly (same result as #scan()).
        if (!this.#spend(7)) return days;
        return this.#weekOffsets.map((o) => start + o); // sorted and unique already
      }
      case 'DAILY': {
        const day = this.#day0 + k;
        this.#scan(days, day, day + 1);
        break;
      }
      case 'HOURLY':
      case 'MINUTELY': {
        const unit = rule.freq === 'HOURLY' ? MS_PER_HOUR : MS_PER_MINUTE;
        const base = rule.freq === 'HOURLY' ? this.#hour0 : this.#minute0;
        const day = Math.floor(((base + k) * unit) / MS_PER_DAY);
        this.#scan(days, day, day + 1);
        break;
      }
    }
    return days.length < 2 ? days : [...new Set(days)].sort((a, b) => a - b);
  }

  /** Adds the matching days of [from, to). */
  #scan(days: number[], from: number, to: number): void {
    if (!this.#spend(to - from)) return;
    for (let day = from; day < to; day++) {
      if (dayMatches(this.#plan, this.#rule, day)) days.push(day);
    }
  }

  /** Same result as #scan() over the month, without per-day calendar conversions. */
  #scanMonth(days: number[], y: number, m: number): void {
    const plan = this.#plan;
    const dim = daysInMonth(y, m);
    if (!this.#spend(dim)) return;
    if (plan.byMonth !== undefined && !plan.byMonth.includes(m)) return;
    const first = daysFromCivil(y, m, 1);
    if (plan.byMonthDay === undefined) {
      for (let d = 1; d <= dim; d++) {
        if (passesDayLimits(plan, this.#rule, first + d - 1, y, m, d)) days.push(first + d - 1);
      }
      return;
    }
    // Only the listed month days can match: test those instead of every day.
    for (const md of plan.byMonthDay) {
      const d = md > 0 ? md : dim + md + 1;
      if (d >= 1 && d <= dim && passesDayLimits(plan, this.#rule, first + d - 1, y, m, d)) {
        days.push(first + d - 1);
      }
    }
  }

  /** SKIP (RFC 7529): replacements for listed month days this month doesn't have. */
  #addSkipped(days: number[], y: number, m: number): void {
    const plan = this.#plan;
    if (this.#skip === 'omit' || plan.byMonthDay === undefined) return;
    if (plan.byMonth !== undefined && !plan.byMonth.includes(m)) return;
    const dim = daysInMonth(y, m);
    for (const md of plan.byMonthDay) {
      if (md <= dim) continue;
      const day =
        this.#skip === 'backward' ? daysFromCivil(y, m, dim) : daysFromCivil(y, m, dim) + 1;
      const c = civilFromDays(day);
      if (passesDayLimits(plan, this.#rule, day, c.y, c.m, c.d)) days.push(day);
    }
  }
}

const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function createEngine(input: EngineInput): Engine {
  return new RuleEngine(input);
}
