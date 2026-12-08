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

export function createEngine(input: EngineInput): Engine {
  const { rule, dtstart, dateOnly, skip, untilLocal, maxIterations } = input;
  const plan = makePlan(rule, dtstart, dateOnly);
  const day0 = Math.floor(dtstart / MS_PER_DAY);
  const c0 = civilFromDays(day0);
  const wkst = weekdayIndex(rule.wkst);
  const weekStart0 = day0 - ((weekdayOf(day0) - wkst + 7) % 7);
  const hour0 = Math.floor(dtstart / MS_PER_HOUR);
  const minute0 = Math.floor(dtstart / MS_PER_MINUTE);

  let periodIndex = 0;
  let buffer: number[] = [];
  let bufferPos = 0;
  let emitted = 0;
  let last = -Infinity;
  let dtstartPending = true;
  let done = false;
  let truncated = false;
  let budget = maxIterations;

  const spend = (n: number): boolean => {
    budget -= n;
    if (budget < 0) {
      truncated = true;
      done = true;
      return false;
    }
    return true;
  };

  /** Times of day (ms) for day-or-longer periods, sorted. */
  const times: number[] = [];
  for (const h of plan.hours)
    for (const mi of plan.minutes) times.push(h * MS_PER_HOUR + mi * MS_PER_MINUTE + plan.second);
  times.sort((a, b) => a - b);

  const addSkipped = (days: number[], y: number, m: number): void => {
    if (skip === 'omit' || plan.byMonthDay === undefined) return;
    if (plan.byMonth !== undefined && !plan.byMonth.includes(m)) return;
    const dim = daysInMonth(y, m);
    for (const md of plan.byMonthDay) {
      if (md <= dim) continue;
      const day = skip === 'backward' ? daysFromCivil(y, m, dim) : daysFromCivil(y, m, dim) + 1;
      const c = civilFromDays(day);
      if (passesDayLimits(plan, rule, day, c.y, c.m, c.d)) days.push(day);
    }
  };

  /** Candidate days of the current period. */
  const periodDays = (): number[] => {
    const days: number[] = [];
    const scan = (from: number, to: number): void => {
      if (!spend(to - from)) return;
      for (let day = from; day < to; day++) if (dayMatches(plan, rule, day)) days.push(day);
    };
    switch (rule.freq) {
      case 'YEARLY': {
        const y = c0.y + periodIndex * rule.interval;
        const months = plan.byMonth ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        for (const m of months) {
          scan(daysFromCivil(y, m, 1), daysFromCivil(y, m, 1) + daysInMonth(y, m));
          addSkipped(days, y, m);
        }
        break;
      }
      case 'MONTHLY': {
        const mi = c0.y * 12 + (c0.m - 1) + periodIndex * rule.interval;
        const y = Math.floor(mi / 12);
        const m = (mi % 12) + 1;
        scan(daysFromCivil(y, m, 1), daysFromCivil(y, m, 1) + daysInMonth(y, m));
        addSkipped(days, y, m);
        break;
      }
      case 'WEEKLY': {
        const start = weekStart0 + periodIndex * 7 * rule.interval;
        scan(start, start + 7);
        break;
      }
      case 'DAILY': {
        const day = day0 + periodIndex * rule.interval;
        scan(day, day + 1);
        break;
      }
      case 'HOURLY':
      case 'MINUTELY': {
        const unit = rule.freq === 'HOURLY' ? MS_PER_HOUR : MS_PER_MINUTE;
        const base = rule.freq === 'HOURLY' ? hour0 : minute0;
        const day = Math.floor(((base + periodIndex * rule.interval) * unit) / MS_PER_DAY);
        scan(day, day + 1);
        break;
      }
    }
    return [...new Set(days)].sort((a, b) => a - b);
  };

  /** Candidate datetimes (local ms) of the current period, BYSETPOS applied. */
  const periodCandidates = (): number[] => {
    let out: number[] = [];
    const days = periodDays();
    if (rule.freq === 'HOURLY' || rule.freq === 'MINUTELY') {
      if (days.length === 0) return out;
      const unit = rule.freq === 'HOURLY' ? MS_PER_HOUR : MS_PER_MINUTE;
      const start =
        ((rule.freq === 'HOURLY' ? hour0 : minute0) + periodIndex * rule.interval) * unit;
      const h = Math.floor((start % MS_PER_DAY) / MS_PER_HOUR);
      if (rule.byHour !== undefined && !rule.byHour.includes(h)) return out;
      if (rule.freq === 'HOURLY') {
        const mins = rule.byMinute ?? [Math.floor((dtstart % MS_PER_HOUR) / MS_PER_MINUTE)];
        out = mins.map((mi) => start + mi * MS_PER_MINUTE + plan.second);
      } else {
        const mi = Math.floor((start % MS_PER_HOUR) / MS_PER_MINUTE);
        if (rule.byMinute !== undefined && !rule.byMinute.includes(mi)) return out;
        out = [start + plan.second];
      }
    } else {
      for (const day of days) for (const t of times) out.push(day * MS_PER_DAY + t);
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
  };

  const fill = (): void => {
    while (!done && bufferPos >= buffer.length) {
      if (!spend(1)) return;
      buffer = periodCandidates();
      bufferPos = 0;
      periodIndex += 1;
      // A period that starts after UNTIL ends the series.
      if (untilLocal !== undefined && buffer.length === 0 && periodStartBeyond(untilLocal)) {
        done = true;
      }
    }
  };

  /** Does the current period start after `until`? (Ends rules whose periods stop matching.) */
  const periodStartBeyond = (until: number): boolean => {
    const unitDays: Record<string, number> = { DAILY: 1, WEEKLY: 7 };
    const span = unitDays[rule.freq];
    if (span !== undefined) {
      const start =
        (rule.freq === 'WEEKLY' ? weekStart0 : day0) + periodIndex * span * rule.interval;
      return start * MS_PER_DAY > until;
    }
    if (rule.freq === 'MONTHLY') {
      const mi = c0.y * 12 + (c0.m - 1) + periodIndex * rule.interval;
      return daysFromCivil(Math.floor(mi / 12), (mi % 12) + 1, 1) * MS_PER_DAY > until;
    }
    if (rule.freq === 'YEARLY')
      return daysFromCivil(c0.y + periodIndex * rule.interval, 1, 1) * MS_PER_DAY > until;
    const unit = rule.freq === 'HOURLY' ? MS_PER_HOUR : MS_PER_MINUTE;
    return (
      ((rule.freq === 'HOURLY' ? hour0 : minute0) + periodIndex * rule.interval) * unit > until
    );
  };

  const accept = (v: number): number | null => {
    if (untilLocal !== undefined && v > untilLocal) {
      done = true;
      return null;
    }
    emitted += 1;
    last = v;
    if (rule.count !== undefined && emitted >= rule.count) done = true;
    return v;
  };

  return {
    get truncated() {
      return truncated;
    },
    next(): number | null {
      if (dtstartPending) {
        dtstartPending = false;
        return accept(dtstart);
      }
      for (;;) {
        if (done) return null;
        fill();
        if (bufferPos >= buffer.length) return null; // fill() only leaves the buffer empty when done
        const v = buffer[bufferPos];
        bufferPos += 1;
        if (v === undefined || v <= last || v < dtstart) continue;
        return accept(v);
      }
    },
    seek(localMs: number): void {
      if (rule.count !== undefined || localMs <= dtstart) return;
      dtstartPending = false;
      last = Math.max(last, dtstart);
      const day = Math.floor(localMs / MS_PER_DAY);
      let k = 0;
      switch (rule.freq) {
        case 'YEARLY':
          k = Math.floor((civilFromDays(day).y - c0.y) / rule.interval);
          break;
        case 'MONTHLY': {
          const c = civilFromDays(day);
          k = Math.floor((c.y * 12 + c.m - (c0.y * 12 + c0.m)) / rule.interval);
          break;
        }
        case 'WEEKLY':
          k = Math.floor((day - weekStart0) / (7 * rule.interval));
          break;
        case 'DAILY':
          k = Math.floor((day - day0) / rule.interval);
          break;
        case 'HOURLY':
          k = Math.floor((Math.floor(localMs / MS_PER_HOUR) - hour0) / rule.interval);
          break;
        case 'MINUTELY':
          k = Math.floor((Math.floor(localMs / MS_PER_MINUTE) - minute0) / rule.interval);
          break;
      }
      // Step back one period: SKIP=forward can push a day into the next period.
      k -= 1;
      if (k > periodIndex) {
        periodIndex = k;
        buffer = [];
        bufferPos = 0;
      }
      last = Math.max(last, localMs - 1);
    },
  };
}
