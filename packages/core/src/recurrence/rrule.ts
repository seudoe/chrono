/**
 * RRULE parsing, validation, normalisation and serialisation (RFC 5545 §3.3.10, prompt 02 §5.2).
 *
 * `parseRRule` returns a normalised {@link RRule}: parts de-duplicated and sorted, defaults made
 * explicit (`interval: 1`, `wkst: 'MO'`). `serializeRRule` writes the canonical text, so
 * `serializeRRule(parseRRule(s))` is stable and `parseRRule(serializeRRule(r))` equals `r`.
 *
 * Not supported (rejected with `RECURRENCE_INVALID_RULE`): BYSECOND, BYEASTER, RSCALE, SKIP
 * inside the rule text (SKIP is `Recurrence.skip`), floating (local) UNTIL values.
 * HOURLY and MINUTELY need `{ allowSubDaily: true }`.
 */
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { daysFromCivil, daysInMonth, formatDate } from '../time/civil.js';
import { instantFromEpochMs, type Instant, type PlainDate } from '../time/time.js';
import { limits } from '../model/limits.js';

export const FREQS = ['YEARLY', 'MONTHLY', 'WEEKLY', 'DAILY', 'HOURLY', 'MINUTELY'] as const;
export type Freq = (typeof FREQS)[number];

/** RFC weekday codes, Monday first (index + 1 = ISO weekday). */
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface ByDay {
  readonly weekday: Weekday;
  /** `2TU` → 2, `-1FR` → -1; absent for every such weekday. */
  readonly ordinal?: number;
}

export type Until =
  | { readonly type: 'instant'; readonly value: Instant }
  | { readonly type: 'date'; readonly value: PlainDate };

export interface RRule {
  readonly freq: Freq;
  readonly interval: number;
  readonly count?: number;
  readonly until?: Until;
  readonly byMonth?: readonly number[];
  readonly byWeekNo?: readonly number[];
  readonly byYearDay?: readonly number[];
  readonly byMonthDay?: readonly number[];
  readonly byDay?: readonly ByDay[];
  readonly byHour?: readonly number[];
  readonly byMinute?: readonly number[];
  readonly bySetPos?: readonly number[];
  readonly wkst: Weekday;
}

export interface ParseRRuleOptions {
  /** Allow FREQ=HOURLY / MINUTELY (off by default, prompt 02 §5.2). */
  readonly allowSubDaily?: boolean;
}

export type RRuleError = DomainError<'RECURRENCE_INVALID_RULE'>;

const fail = (message: string, details?: Record<string, unknown>): Result<never, RRuleError> =>
  err(domainError('RECURRENCE_INVALID_RULE', message, details));

/** Weekday code → ISO weekday 1..7. */
export function weekdayIndex(w: Weekday): number {
  return WEEKDAYS.indexOf(w) + 1;
}

function parseIntList(
  name: string,
  value: string,
  min: number,
  max: number,
  allowNegative: boolean,
): Result<number[], RRuleError> {
  const out: number[] = [];
  for (const raw of value.split(',')) {
    if (!/^[+-]?\d{1,3}$/.test(raw))
      return fail(`${name} must be a list of integers.`, { part: name, value });
    const n = Number(raw);
    const abs = Math.abs(n);
    if (n === 0 || abs < min || abs > max || (n < 0 && !allowNegative)) {
      return fail(`${name} value ${raw} is out of range.`, { part: name, value });
    }
    out.push(n);
  }
  return ok([...new Set(out)].sort((a, b) => a - b));
}

function parseZeroBasedList(
  name: string,
  value: string,
  max: number,
): Result<number[], RRuleError> {
  const out: number[] = [];
  for (const raw of value.split(',')) {
    if (!/^\d{1,2}$/.test(raw) || Number(raw) > max) {
      return fail(`${name} value ${raw} is out of range.`, { part: name, value });
    }
    out.push(Number(raw));
  }
  return ok([...new Set(out)].sort((a, b) => a - b));
}

function parseByDay(value: string): Result<ByDay[], RRuleError> {
  const out: ByDay[] = [];
  const seen = new Set<string>();
  for (const raw of value.split(',')) {
    const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(raw);
    if (m === null) return fail(`BYDAY value ${raw} is not valid.`, { part: 'BYDAY', value });
    const weekday = m[2] as Weekday;
    if (m[1] === undefined) {
      if (!seen.has(weekday)) out.push({ weekday });
      seen.add(weekday);
      continue;
    }
    const ordinal = Number(m[1]);
    if (ordinal === 0 || Math.abs(ordinal) > 53) {
      return fail(`BYDAY ordinal ${m[1]} is out of range.`, { part: 'BYDAY', value });
    }
    const key = `${String(ordinal)}${weekday}`;
    if (!seen.has(key)) out.push({ weekday, ordinal });
    seen.add(key);
  }
  return ok(
    out.sort(
      (a, b) =>
        (a.ordinal ?? 0) - (b.ordinal ?? 0) || weekdayIndex(a.weekday) - weekdayIndex(b.weekday),
    ),
  );
}

function parseUntil(value: string): Result<Until, RRuleError> {
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  const parts = date ?? dateTime;
  if (parts === null) return fail('UNTIL must be YYYYMMDD or YYYYMMDDTHHMMSSZ.', { value });
  const [y, mo, d] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo))
    return fail('UNTIL is not a real date.', { value });
  const days = daysFromCivil(y, mo, d);
  if (dateTime === null) return ok({ type: 'date', value: formatDate(days) as PlainDate });
  if (dateTime[7] !== 'Z') {
    return fail('UNTIL must be in UTC (end with Z) for timed series.', { value });
  }
  const [h, mi, s] = [Number(dateTime[4]), Number(dateTime[5]), Number(dateTime[6])];
  if (h > 23 || mi > 59 || s > 59) return fail('UNTIL is not a real time.', { value });
  return ok({
    type: 'instant',
    value: instantFromEpochMs(days * 86_400_000 + ((h * 60 + mi) * 60 + s) * 1000),
  });
}

/**
 * Parses an RRULE value (with or without the `RRULE:` prefix; part names are case-insensitive).
 *
 * Errors: `RECURRENCE_INVALID_RULE` with `details.part` naming the offending part when known.
 */
export function parseRRule(
  text: string,
  options: ParseRRuleOptions = {},
): Result<RRule, RRuleError> {
  if (text.length > limits.rruleMaxLength) return fail('The rule is too long.');
  const body = text.trim().replace(/^RRULE:/i, '');
  if (body === '') return fail('The rule is empty.');

  const parts = new Map<string, string>();
  for (const piece of body.split(';')) {
    const eq = piece.indexOf('=');
    if (eq <= 0 || eq === piece.length - 1) return fail(`"${piece}" is not NAME=VALUE.`);
    const name = piece.slice(0, eq).toUpperCase();
    if (parts.has(name)) return fail(`${name} appears twice.`, { part: name });
    parts.set(name, piece.slice(eq + 1).toUpperCase());
  }

  const freq = parts.get('FREQ');
  if (freq === undefined) return fail('FREQ is required.', { part: 'FREQ' });
  if (!(FREQS as readonly string[]).includes(freq))
    return fail(`FREQ=${freq} is not supported.`, { part: 'FREQ' });
  const f = freq as Freq;
  if ((f === 'HOURLY' || f === 'MINUTELY') && options.allowSubDaily !== true) {
    return fail(`FREQ=${f} is not enabled.`, { part: 'FREQ' });
  }

  const rule: {
    -readonly [K in keyof RRule]: RRule[K];
  } = { freq: f, interval: 1, wkst: 'MO' };

  for (const [name, value] of parts) {
    switch (name) {
      case 'FREQ':
        break;
      case 'INTERVAL': {
        if (!/^\d{1,4}$/.test(value) || Number(value) < 1)
          return fail('INTERVAL must be 1-9999.', { part: name });
        rule.interval = Number(value);
        break;
      }
      case 'COUNT': {
        if (
          !/^\d{1,6}$/.test(value) ||
          Number(value) < 1 ||
          Number(value) > limits.maxRecurrenceCount
        ) {
          return fail(`COUNT must be 1-${String(limits.maxRecurrenceCount)}.`, { part: name });
        }
        rule.count = Number(value);
        break;
      }
      case 'UNTIL': {
        const u = parseUntil(value);
        if (!u.ok) return u;
        rule.until = u.value;
        break;
      }
      case 'BYMONTH': {
        const r = parseIntList(name, value, 1, 12, false);
        if (!r.ok) return r;
        rule.byMonth = r.value;
        break;
      }
      case 'BYWEEKNO': {
        const r = parseIntList(name, value, 1, 53, true);
        if (!r.ok) return r;
        rule.byWeekNo = r.value;
        break;
      }
      case 'BYYEARDAY': {
        const r = parseIntList(name, value, 1, 366, true);
        if (!r.ok) return r;
        rule.byYearDay = r.value;
        break;
      }
      case 'BYMONTHDAY': {
        const r = parseIntList(name, value, 1, 31, true);
        if (!r.ok) return r;
        rule.byMonthDay = r.value;
        break;
      }
      case 'BYDAY': {
        const r = parseByDay(value);
        if (!r.ok) return r;
        rule.byDay = r.value;
        break;
      }
      case 'BYHOUR': {
        const r = parseZeroBasedList(name, value, 23);
        if (!r.ok) return r;
        rule.byHour = r.value;
        break;
      }
      case 'BYMINUTE': {
        const r = parseZeroBasedList(name, value, 59);
        if (!r.ok) return r;
        rule.byMinute = r.value;
        break;
      }
      case 'BYSETPOS': {
        const r = parseIntList(name, value, 1, 366, true);
        if (!r.ok) return r;
        rule.bySetPos = r.value;
        break;
      }
      case 'WKST': {
        if (!(WEEKDAYS as readonly string[]).includes(value))
          return fail(`WKST=${value} is not a weekday.`, { part: name });
        rule.wkst = value as Weekday;
        break;
      }
      default:
        return fail(`${name} is not supported.`, { part: name });
    }
  }

  return validateRRule(rule);
}

/** Cross-part rules of RFC 5545 §3.3.10. */
function validateRRule(r: RRule): Result<RRule, RRuleError> {
  if (r.count !== undefined && r.until !== undefined)
    return fail('COUNT and UNTIL cannot both be set.', { part: 'COUNT' });
  if (r.byWeekNo !== undefined && r.freq !== 'YEARLY')
    return fail('BYWEEKNO is only valid with FREQ=YEARLY.', { part: 'BYWEEKNO' });
  if (r.byYearDay !== undefined && ['MONTHLY', 'WEEKLY', 'DAILY'].includes(r.freq)) {
    return fail(`BYYEARDAY is not valid with FREQ=${r.freq}.`, { part: 'BYYEARDAY' });
  }
  if (r.byMonthDay !== undefined && r.freq === 'WEEKLY')
    return fail('BYMONTHDAY is not valid with FREQ=WEEKLY.', { part: 'BYMONTHDAY' });
  if (r.byDay?.some((d) => d.ordinal !== undefined) === true) {
    if (r.freq !== 'MONTHLY' && r.freq !== 'YEARLY') {
      return fail('BYDAY ordinals (e.g. 2TU) need FREQ=MONTHLY or YEARLY.', { part: 'BYDAY' });
    }
    if (r.freq === 'YEARLY' && r.byWeekNo !== undefined) {
      return fail('BYDAY ordinals cannot be combined with BYWEEKNO.', { part: 'BYDAY' });
    }
    const monthScoped = r.freq === 'MONTHLY' || r.byMonth !== undefined;
    if (monthScoped && r.byDay.some((d) => d.ordinal !== undefined && Math.abs(d.ordinal) > 5)) {
      return fail('Within a month, BYDAY ordinals are -5..5.', { part: 'BYDAY' });
    }
  }
  if (r.bySetPos !== undefined) {
    const hasOther =
      r.byMonth ?? r.byWeekNo ?? r.byYearDay ?? r.byMonthDay ?? r.byDay ?? r.byHour ?? r.byMinute;
    if (hasOther === undefined)
      return fail('BYSETPOS needs another BYxxx part.', { part: 'BYSETPOS' });
  }
  return ok(r);
}

const list = (xs: readonly number[]): string => xs.join(',');

/** Writes the canonical RRULE text (no `RRULE:` prefix). */
export function serializeRRule(r: RRule): string {
  const out = [`FREQ=${r.freq}`];
  if (r.interval !== 1) out.push(`INTERVAL=${String(r.interval)}`);
  if (r.count !== undefined) out.push(`COUNT=${String(r.count)}`);
  if (r.until !== undefined) {
    out.push(
      `UNTIL=${
        r.until.type === 'date'
          ? r.until.value.replace(/-/g, '')
          : r.until.value.replace(/[-:]/g, '').replace(/\.\d+/, '')
      }`,
    );
  }
  if (r.byMonth !== undefined) out.push(`BYMONTH=${list(r.byMonth)}`);
  if (r.byWeekNo !== undefined) out.push(`BYWEEKNO=${list(r.byWeekNo)}`);
  if (r.byYearDay !== undefined) out.push(`BYYEARDAY=${list(r.byYearDay)}`);
  if (r.byMonthDay !== undefined) out.push(`BYMONTHDAY=${list(r.byMonthDay)}`);
  if (r.byDay !== undefined) {
    out.push(
      `BYDAY=${r.byDay.map((d) => `${d.ordinal === undefined ? '' : String(d.ordinal)}${d.weekday}`).join(',')}`,
    );
  }
  if (r.byHour !== undefined) out.push(`BYHOUR=${list(r.byHour)}`);
  if (r.byMinute !== undefined) out.push(`BYMINUTE=${list(r.byMinute)}`);
  if (r.bySetPos !== undefined) out.push(`BYSETPOS=${list(r.bySetPos)}`);
  if (r.wkst !== 'MO') out.push(`WKST=${r.wkst}`);
  return out.join(';');
}
