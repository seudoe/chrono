/**
 * Time (prompt 02 §3). Three representations, and nothing else:
 *
 * | Kind             | Type                | Used for                          |
 * |------------------|---------------------|-----------------------------------|
 * | Absolute instant | {@link Instant}     | moments, interval start/end       |
 * | Zoned local      | `ZonedDateTime`     | recurrence expansion, display     |
 * | Calendar date    | {@link PlainDate}   | calendar periods, all-day spans   |
 *
 * DST rules (RFC 5545 §3.3.5), applied everywhere a local time becomes an instant:
 * - a local time inside a spring-forward **gap** does not exist; it is shifted forward by the
 *   length of the gap (Temporal `disambiguation: 'compatible'`) and flagged `dst-gap`;
 * - a local time inside a fall-back **overlap** is ambiguous; the **earlier** instant is used.
 */
import type { Brand } from '../ids/ids.js';
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { MS_PER_DAY, civilFromDays, daysFromCivil } from './civil.js';
import { Temporal } from './temporal.js';

/** An absolute instant: a canonical ISO 8601 UTC string, e.g. `2026-12-05T09:30:00Z`. Millisecond precision. */
export type Instant = Brand<string, 'Instant'>;

/** A calendar date, `YYYY-MM-DD`. Calendar periods use exclusive ends. */
export type PlainDate = Brand<string, 'PlainDate'>;

/** A validated IANA time zone name, e.g. `Asia/Kolkata`. Offsets like `+05:30` are not zones. */
export type IanaZone = Brand<string, 'IanaZone'>;

/** A local wall-clock date-time without a zone, `YYYY-MM-DDTHH:mm[:ss[.sss]]`. */
export type LocalDateTime = Brand<string, 'LocalDateTime'>;

export type ZonedDateTime = Temporal.ZonedDateTime;

const INSTANT_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const PLAIN_DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_LIKE = /^(?:[+-]\d|UTC[+-]|GMT[+-])/i;

/** Shape check for {@link Instant} (does not validate the calendar). */
export function isInstantString(value: string): value is Instant {
  return INSTANT_SHAPE.test(value);
}

/** Shape check for {@link PlainDate} (does not validate the calendar). */
export function isPlainDateString(value: string): value is PlainDate {
  return PLAIN_DATE_SHAPE.test(value);
}

// ---- Instants ----------------------------------------------------------------------------------

/** Builds an instant from epoch milliseconds. Throws only on a non-integer or out-of-range value (programmer bug). */
export function instantFromEpochMs(ms: number): Instant {
  // Fast path (hot in expansion): civil math for integer ms in years 1000–9999, identical to
  // Temporal's canonical output (differential-tested). Everything else goes to Temporal.
  const days = Math.floor(ms / MS_PER_DAY);
  const datePart = datePrefix(days);
  if (datePart === '' || !Number.isInteger(ms)) {
    return Temporal.Instant.fromEpochMilliseconds(ms).toString() as Instant;
  }
  return `${datePart}${timeSuffix(ms - days * MS_PER_DAY)}` as Instant;
}

/*
 * Formatting memos. Expansion formats long runs of instants that share a day (an occurrence's
 * start and end) or a time of day (every occurrence of a series), so the last results are kept.
 */
let prefixDays = NaN;
let prefixY = 0;
let prefixM = 0;
let prefixD = 0;
let prefix = '';
let suffixT0 = NaN;
let suffix0 = '';
let suffixT1 = NaN;
let suffix1 = '';
const two = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));

/** `YYYY-MM-DDT` of an epoch day, or '' outside years 1000–9999 (Temporal handles those). */
function datePrefix(days: number): string {
  if (days === prefixDays) return prefix;
  const step = days - prefixDays;
  if (step > 0 && step < 28 && prefixD + step <= 28) {
    prefixD += step; // still inside the same month: no calendar conversion needed
  } else {
    const c = civilFromDays(days);
    prefixY = c.y;
    prefixM = c.m;
    prefixD = c.d;
  }
  prefixDays = days;
  prefix =
    prefixY < 1000 || prefixY > 9999 ? '' : `${String(prefixY)}-${two(prefixM)}-${two(prefixD)}T`;
  return prefix;
}

/** `HH:MM:SS[.fff]Z` of a time of day in ms. */
function timeSuffix(t: number): string {
  if (t === suffixT0) return suffix0;
  if (t === suffixT1) return suffix1;
  const msPart = t % 1000;
  const sec = (t - msPart) / 1000;
  const fraction =
    msPart === 0
      ? ''
      : `.${String(msPart + 1000)
          .slice(1)
          .replace(/0+$/, '')}`;
  const text = `${two(Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}${fraction}Z`;
  suffixT1 = suffixT0;
  suffix1 = suffix0;
  suffixT0 = t;
  suffix0 = text;
  return text;
}

/** Digits of `s` in [from, to) as a number, or NaN when any is not 0–9. */
function digits(s: string, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    const d = s.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return NaN;
    n = n * 10 + d;
  }
  return n;
}

/** Epoch milliseconds of an instant (the storage form, prompt 02 §3). */
export function instantToEpochMs(instant: Instant): number {
  // Fast path for the canonical `YYYY-MM-DDTHH:MM:SS[.f{1,3}]Z` form; anything else → Temporal.
  const len = instant.length;
  const ms =
    len === 20
      ? 0
      : len >= 22 && len <= 24 && instant[19] === '.'
        ? digits(instant, 20, len - 1) * 10 ** (24 - len)
        : NaN;
  const value =
    instant[4] === '-' &&
    instant[7] === '-' &&
    instant[10] === 'T' &&
    instant[13] === ':' &&
    instant[16] === ':' &&
    instant[len - 1] === 'Z'
      ? daysFromCivil(digits(instant, 0, 4), digits(instant, 5, 7), digits(instant, 8, 10)) *
          MS_PER_DAY +
        ((digits(instant, 11, 13) * 60 + digits(instant, 14, 16)) * 60 + digits(instant, 17, 19)) *
          1000 +
        ms
      : NaN;
  return Number.isNaN(value) ? Temporal.Instant.from(instant).epochMilliseconds : value;
}

/**
 * Parses an ISO 8601 date-time **with** an offset or `Z` and returns the canonical UTC
 * {@link Instant}, truncated to milliseconds. Strings without an offset are rejected: they are
 * local times, see {@link localToInstant}.
 *
 * Errors: `TIME_INVALID_INSTANT`.
 */
export function parseInstant(value: string): Result<Instant, DomainError<'TIME_INVALID_INSTANT'>> {
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    return err(
      domainError('TIME_INVALID_INSTANT', 'An instant needs a UTC offset or Z.', { value }),
    );
  }
  try {
    const ms = Temporal.Instant.from(value).epochMilliseconds;
    return ok(instantFromEpochMs(ms));
  } catch {
    return err(domainError('TIME_INVALID_INSTANT', 'Not a valid date-time.', { value }));
  }
}

/** -1, 0 or 1. */
export function compareInstants(a: Instant, b: Instant): -1 | 0 | 1 {
  const d = instantToEpochMs(a) - instantToEpochMs(b);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

/** The earlier / later of two instants. */
export function minInstant(a: Instant, b: Instant): Instant {
  return compareInstants(a, b) <= 0 ? a : b;
}
export function maxInstant(a: Instant, b: Instant): Instant {
  return compareInstants(a, b) >= 0 ? a : b;
}

// ---- Plain dates -------------------------------------------------------------------------------

/**
 * Parses `YYYY-MM-DD` and validates the calendar (no Feb 30).
 *
 * Errors: `TIME_INVALID_DATE`.
 */
export function parsePlainDate(value: string): Result<PlainDate, DomainError<'TIME_INVALID_DATE'>> {
  if (!isPlainDateString(value)) {
    return err(domainError('TIME_INVALID_DATE', 'Dates use the form YYYY-MM-DD.', { value }));
  }
  try {
    const d = Temporal.PlainDate.from(value, { overflow: 'reject' });
    return ok(d.toString() as PlainDate);
  } catch {
    return err(domainError('TIME_INVALID_DATE', 'Not a real calendar date.', { value }));
  }
}

export function comparePlainDates(a: PlainDate, b: PlainDate): -1 | 0 | 1 {
  return Temporal.PlainDate.compare(Temporal.PlainDate.from(a), Temporal.PlainDate.from(b)) as
    -1 | 0 | 1;
}

/** Adds (or subtracts) whole days. */
export function addDays(date: PlainDate, days: number): PlainDate {
  return Temporal.PlainDate.from(date).add({ days }).toString() as PlainDate;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: PlainDate, b: PlainDate): number {
  return Temporal.PlainDate.from(a).until(Temporal.PlainDate.from(b), { largestUnit: 'day' }).days;
}

/** ISO weekday, Monday = 1 … Sunday = 7. */
export function dayOfWeek(date: PlainDate): number {
  return Temporal.PlainDate.from(date).dayOfWeek;
}

/** The calendar date of `instant` as seen in `zone`. */
export function dateInZone(instant: Instant, zone: IanaZone): PlainDate {
  return toZoned(instant, zone).toPlainDate().toString() as PlainDate;
}

// ---- Zones -------------------------------------------------------------------------------------

/**
 * Validates an IANA zone name against the runtime's tz database and returns its canonical
 * spelling (case-normalised). Offsets such as `+05:30`, `UTC+5` or `GMT-3` are rejected: they are
 * not zones and do not follow DST.
 *
 * Errors: `TIME_INVALID_ZONE`.
 */
export function parseZone(value: string): Result<IanaZone, DomainError<'TIME_INVALID_ZONE'>> {
  if (value.trim() !== value || value === '' || OFFSET_LIKE.test(value)) {
    return err(domainError('TIME_INVALID_ZONE', 'Not an IANA time zone name.', { value }));
  }
  try {
    return ok(
      Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(value).timeZoneId as IanaZone,
    );
  } catch {
    return err(domainError('TIME_INVALID_ZONE', 'Unknown time zone.', { value }));
  }
}

/** The UTC zone. */
export const UTC = 'UTC' as IanaZone;

/**
 * For imported data that carries only a fixed UTC offset and truly no zone (prompt 02 §3):
 * returns the matching `Etc/GMT±h` zone, flagged so the app can warn. Only whole-hour offsets
 * have an `Etc/GMT` zone; other offsets (e.g. +05:30) return `TIME_OFFSET_NOT_REPRESENTABLE` and
 * the importer falls back to the user's zone with a warning.
 *
 * Note the POSIX sign inversion: UTC+5 is `Etc/GMT-5`.
 */
export function zoneForFixedOffset(
  offsetMinutes: number,
): Result<{ zone: IanaZone; flagged: true }, DomainError<'TIME_OFFSET_NOT_REPRESENTABLE'>> {
  if (
    !Number.isInteger(offsetMinutes) ||
    offsetMinutes % 60 !== 0 ||
    Math.abs(offsetMinutes) > 14 * 60
  ) {
    return err(
      domainError('TIME_OFFSET_NOT_REPRESENTABLE', 'No IANA zone exists for this fixed offset.', {
        offsetMinutes,
      }),
    );
  }
  const hours = offsetMinutes / 60;
  const zone = (
    hours === 0 ? 'Etc/GMT' : `Etc/GMT${hours > 0 ? '-' : '+'}${String(Math.abs(hours))}`
  ) as IanaZone;
  return ok({ zone, flagged: true });
}

// ---- Zoned conversions -------------------------------------------------------------------------

/** The instant as a Temporal `ZonedDateTime` in `zone`. */
export function toZoned(instant: Instant, zone: IanaZone): ZonedDateTime {
  return Temporal.Instant.from(instant).toZonedDateTimeISO(zone);
}

/** Back from a `ZonedDateTime` to a canonical {@link Instant} (millisecond precision). */
export function fromZoned(zdt: ZonedDateTime): Instant {
  return instantFromEpochMs(zdt.epochMilliseconds);
}

/** Result of turning a wall-clock time into an instant. */
export interface LocalResolution {
  readonly instant: Instant;
  /** Set when the requested local time did not exist and was shifted forward (spring-forward gap). */
  readonly adjusted?: 'dst-gap';
}

/**
 * Resolves a wall-clock time in `zone` to an instant using the module's DST rules: a time inside
 * a gap moves forward by the gap and is flagged `dst-gap`; an ambiguous time takes the earlier
 * instant.
 */
export function resolveLocal(local: Temporal.PlainDateTime, zone: IanaZone): LocalResolution {
  const zdt = local.toZonedDateTime(zone, { disambiguation: 'compatible' });
  const instant = fromZoned(zdt);
  return Temporal.PlainDateTime.compare(zdt.toPlainDateTime(), local) === 0
    ? { instant }
    : { instant, adjusted: 'dst-gap' };
}

/**
 * Parses a local date-time string and resolves it in `zone` (see {@link resolveLocal}).
 *
 * Errors: `TIME_INVALID_INSTANT`.
 */
export function localToInstant(
  local: string,
  zone: IanaZone,
): Result<LocalResolution, DomainError<'TIME_INVALID_INSTANT'>> {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/.test(local)) {
    return err(
      domainError('TIME_INVALID_INSTANT', 'Local times use YYYY-MM-DDTHH:mm[:ss].', { local }),
    );
  }
  try {
    return ok(resolveLocal(Temporal.PlainDateTime.from(local, { overflow: 'reject' }), zone));
  } catch {
    return err(domainError('TIME_INVALID_INSTANT', 'Not a valid local date-time.', { local }));
  }
}

/** The start of `date` (00:00, or the first existing time after a midnight gap) in `zone`. */
export function startOfDay(date: PlainDate, zone: IanaZone): Instant {
  return fromZoned(Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: zone }));
}
