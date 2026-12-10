/**
 * Helpers that build valid `temporal` and `recurrence` values, so you never write them by hand.
 * Bad input throws `VALIDATION_FAILED` before anything is sent.
 */
import { Temporal as T } from '@chrono/core/temporal';
import { ChronoError } from './errors.js';
import type { Instant, PlainDate, Recurrence, Temporal, Zone } from './types.js';

const invalid = (message: string): ChronoError => new ChronoError('VALIDATION_FAILED', message);

function attempt<R>(what: string, fn: () => R): R {
  try {
    return fn();
  } catch {
    throw invalid(what);
  }
}

const zoneOf = (zone: Zone): Zone =>
  attempt(`"${zone}" is not a time zone.`, () => {
    T.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone);
    return zone;
  });

/** The user's time zone. */
function zone(): Zone {
  return T.Now.timeZoneId();
}

/**
 * Reads ISO 8601 text. A value with `Z` or an offset is already exact; a bare local time such as
 * `2026-01-26T09:30` is read in `inZone` (default: the user's zone).
 */
function parseISO(text: string, inZone?: Zone): Instant {
  return attempt(`"${text}" is not an ISO date-time.`, () => {
    if (/(Z|[+-]\d{2}(:?\d{2})?)(\[.*\])?$/i.test(text)) return T.Instant.from(text).toString();
    if (!text.includes('T')) throw new Error('date only');
    return T.PlainDateTime.from(text)
      .toZonedDateTime(inZone ?? zone())
      .toInstant()
      .toString();
  });
}

/** Seconds since 1970, as many APIs return them. */
function fromEpochSeconds(seconds: number): Instant {
  if (!Number.isFinite(seconds)) throw invalid('Epoch seconds must be a number.');
  return T.Instant.fromEpochMilliseconds(Math.round(seconds * 1000)).toString();
}

/** A single point in time, such as a deadline. */
function moment(at: Instant, inZone: Zone = zone()): Temporal {
  return { shape: 'moment', at: parseISO(at, inZone), zone: zoneOf(inZone) };
}

/** A span with a start and an end. Give `endZone` for flights and the like. */
function interval(start: Instant, end: Instant, inZone: Zone = zone(), endZone = inZone): Temporal {
  const from = parseISO(start, inZone);
  const to = parseISO(end, endZone);
  if (T.Instant.compare(to, from) <= 0) throw invalid('An interval must end after it starts.');
  return {
    shape: 'interval',
    start: from,
    startZone: zoneOf(inZone),
    end: to,
    endZone: zoneOf(endZone),
  };
}

const date = (text: string): T.PlainDate =>
  attempt(`"${text}" is not a date (YYYY-MM-DD).`, () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error('shape');
    return T.PlainDate.from(text, { overflow: 'reject' });
  });

/** Whole days. `endDateExclusive` is the first day NOT included; omitted means one day. */
function allDay(startDate: PlainDate, endDateExclusive?: PlainDate): Temporal {
  const from = date(startDate);
  const to = endDateExclusive === undefined ? from.add({ days: 1 }) : date(endDateExclusive);
  if (T.PlainDate.compare(to, from) <= 0) throw invalid('The end date must be after the start.');
  return {
    shape: 'calendar_period',
    startDate: from.toString(),
    endDate: to.toString(),
    granularity: 'day',
  };
}

export const time = { zone, parseISO, fromEpochSeconds, moment, interval, allDay };

export const recurrence = {
  /** An RFC 5545 rule, for example `FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=26`. */
  rule(rrule: string): Recurrence {
    const text = rrule.replace(/^RRULE:/i, '');
    if (!/(^|;)FREQ=(SECONDLY|MINUTELY|HOURLY|DAILY|WEEKLY|MONTHLY|YEARLY)(;|$)/.test(text)) {
      throw invalid('A rule needs FREQ=…, for example FREQ=WEEKLY;BYDAY=MO.');
    }
    return { kind: 'rule', rrule: text };
  },
  /** Every fixed duration, for example `PT34H`. */
  every(duration: string, options: { count?: number; until?: Instant } = {}): Recurrence {
    if (!/^PT(?=\d)(\d+H)?(\d+M)?(\d+S)?$/.test(duration)) {
      throw invalid('Use an exact duration in hours, minutes or seconds, for example PT34H.');
    }
    return { kind: 'interval', every: duration, ...options };
  },
};
