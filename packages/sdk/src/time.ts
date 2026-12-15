/**
 * Helpers that build valid `temporal` and `recurrence` values, so you never write them by hand.
 * Bad input throws `VALIDATION_FAILED` before anything is sent. They use the platform's `Intl`
 * time zone data, so they add nothing to your bundle.
 */
import { KalendsError } from './errors.js';
import type { Instant, PlainDate, Recurrence, Temporal, Zone } from './types.js';

const invalid = (message: string): KalendsError => new KalendsError('VALIDATION_FAILED', message);
const DAY = 86_400_000;
const formats = new Map<Zone, Intl.DateTimeFormat>();

function formatOf(zone: Zone): Intl.DateTimeFormat {
  let f = formats.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      throw invalid(`"${zone}" is not a time zone.`);
    }
    formats.set(zone, f);
  }
  return f;
}

/** How far the zone's clock is ahead of UTC at that moment. */
function offsetAt(epoch: number, zone: Zone): number {
  const parts: Record<string, number> = {};
  for (const p of formatOf(zone).formatToParts(epoch)) parts[p.type] = Number(p.value);
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(epoch / 1000) * 1000;
}

/**
 * A wall-clock time (written as if it were UTC) to an instant. A time that happens twice takes
 * the first; one that the clocks skip moves forward by the length of the gap.
 */
function toEpoch(wall: number, zone: Zone): number {
  const before = offsetAt(wall - DAY, zone);
  const real = [before, offsetAt(wall + DAY, zone)]
    .map((offset) => wall - offset)
    .filter((epoch) => offsetAt(epoch, zone) === wall - epoch);
  return real.length > 0 ? Math.min(...real) : wall - before;
}

const instantText = (epoch: number): Instant => new Date(epoch).toISOString().replace('.000Z', 'Z');

/** `Date.UTC` that rejects values such as month 13 or 30 February. */
function utc(fields: number[]): number {
  const [y = 0, mo = 1, d = 1, h = 0, mi = 0, s = 0] = fields;
  const epoch = Date.UTC(y, mo - 1, d, h, mi, s);
  const back = new Date(epoch).toISOString().slice(0, 19).split(/[-T:]/).map(Number);
  if (back.some((v, i) => v !== (fields[i] ?? 0))) throw new Error('out of range');
  return epoch;
}

const DATE_TIME =
  /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-]\d\d(?::?\d\d)?)?(?:\[[^\]]*\])?$/i;

/** The user's time zone. */
function zone(): Zone {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Reads ISO 8601 text. A value with `Z` or an offset is already exact; a bare local time such as
 * `2026-01-26T09:30` is read in `inZone` (default: the user's zone).
 */
function parseISO(text: string, inZone?: Zone): Instant {
  const m = DATE_TIME.exec(text);
  if (m === null) throw invalid(`"${text}" is not an ISO date-time.`);
  const [, y, mo, d, h, mi, s = '0', fraction = '', offset] = m;
  let wall: number;
  try {
    wall = utc([y, mo, d, h, mi, s].map(Number));
  } catch {
    throw invalid(`"${text}" is not a real date and time.`);
  }
  wall += Number(fraction.padEnd(3, '0').slice(0, 3));
  if (offset === undefined) return instantText(toEpoch(wall, inZone ?? zone()));
  const sign = offset.startsWith('-') ? -1 : 1;
  const digits = offset.slice(1).replace(':', '').padEnd(4, '0');
  const minutes =
    offset.toUpperCase() === 'Z' ? 0 : Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4));
  return instantText(wall - sign * minutes * 60_000);
}

/** Seconds since 1970, as many APIs return them. */
function fromEpochSeconds(seconds: number): Instant {
  const ms = Math.round(seconds * 1000);
  if (!Number.isFinite(ms) || Math.abs(ms) > 2.5e14) {
    throw invalid('Epoch seconds must be a number of seconds since 1970.');
  }
  return instantText(ms);
}

const zoneOf = (value: Zone): Zone => {
  formatOf(value);
  return value;
};

/** A single point in time, such as a deadline. */
function moment(at: Instant, inZone: Zone = zone()): Temporal {
  return { shape: 'moment', zone: zoneOf(inZone), at: parseISO(at, inZone) };
}

/** A span with a start and an end. Give `endZone` for flights and the like. */
function interval(start: Instant, end: Instant, inZone: Zone = zone(), endZone = inZone): Temporal {
  const startZone = zoneOf(inZone);
  const lastZone = zoneOf(endZone);
  const first = parseISO(start, startZone);
  const last = parseISO(end, lastZone);
  if (Date.parse(last) <= Date.parse(first)) throw invalid('An interval must end after it starts.');
  return { shape: 'interval', start: first, startZone, end: last, endZone: lastZone };
}

function date(text: string): number {
  try {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
    if (m === null) throw new Error('shape');
    return utc(m.slice(1).map(Number));
  } catch {
    throw invalid(`"${text}" is not a date (YYYY-MM-DD).`);
  }
}

/** Whole days. `endDateExclusive` is the first day NOT included; omitted means one day. */
function allDay(startDate: PlainDate, endDateExclusive?: PlainDate): Temporal {
  const first = date(startDate);
  const end = endDateExclusive === undefined ? first + DAY : date(endDateExclusive);
  if (end <= first) throw invalid('The end date must be after the start.');
  return {
    shape: 'calendar_period',
    startDate,
    endDate: new Date(end).toISOString().slice(0, 10),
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
