import { describe, expect, it } from 'vitest';
import type { IanaZone, Instant, PlainDate } from './index.js';
import {
  UTC,
  addDays,
  compareInstants,
  comparePlainDates,
  dateInZone,
  dayOfWeek,
  daysBetween,
  instantFromEpochMs,
  instantToEpochMs,
  isInstantString,
  isPlainDateString,
  localToInstant,
  maxInstant,
  minInstant,
  parseInstant,
  parsePlainDate,
  parseZone,
  startOfDay,
  toZoned,
  zoneForFixedOffset,
} from './index.js';

const NY = 'America/New_York' as IanaZone;
const LONDON = 'Europe/London' as IanaZone;
const KOLKATA = 'Asia/Kolkata' as IanaZone;
const LORD_HOWE = 'Australia/Lord_Howe' as IanaZone;
const APIA = 'Pacific/Apia' as IanaZone;
const I = (s: string) => s as Instant;
const D = (s: string) => s as PlainDate;

describe('shape checks', () => {
  it('accepts UTC instants only', () => {
    expect(isInstantString('2026-12-05T09:30:00Z')).toBe(true);
    expect(isInstantString('2026-12-05T09:30:00.123Z')).toBe(true);
    expect(isInstantString('2026-12-05T09:30:00+05:30')).toBe(false);
    expect(isInstantString('2026-12-05')).toBe(false);
  });

  it('accepts YYYY-MM-DD dates', () => {
    expect(isPlainDateString('2026-12-05')).toBe(true);
    expect(isPlainDateString('2026-12-5')).toBe(false);
  });
});

describe('instants', () => {
  it('parses offsets and normalises to canonical UTC', () => {
    expect(parseInstant('2026-12-05T15:00:00+05:30')).toEqual({
      ok: true,
      value: '2026-12-05T09:30:00Z',
    });
    expect(parseInstant('2026-12-05T09:30:00.1234Z')).toEqual({
      ok: true,
      value: '2026-12-05T09:30:00.123Z',
    });
  });

  it('rejects local times and garbage', () => {
    for (const bad of ['2026-12-05T09:30:00', 'tomorrow', '2026-13-05T09:30:00Z']) {
      const r = parseInstant(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('TIME_INVALID_INSTANT');
    }
  });

  it('round-trips epoch milliseconds', () => {
    const i = instantFromEpochMs(1_765_000_000_123);
    expect(i).toBe('2025-12-06T05:46:40.123Z');
    expect(instantToEpochMs(i)).toBe(1_765_000_000_123);
  });

  it('compares and picks min/max', () => {
    const a = I('2026-01-01T00:00:00Z');
    const b = I('2026-01-01T00:00:00.001Z');
    expect(compareInstants(a, b)).toBe(-1);
    expect(compareInstants(b, a)).toBe(1);
    expect(compareInstants(a, a)).toBe(0);
    expect(minInstant(a, b)).toBe(a);
    expect(minInstant(b, a)).toBe(a);
    expect(maxInstant(a, b)).toBe(b);
    expect(maxInstant(b, a)).toBe(b);
  });
});

describe('plain dates', () => {
  it('validates the calendar', () => {
    expect(parsePlainDate('2028-02-29')).toEqual({ ok: true, value: '2028-02-29' });
    expect(parsePlainDate('2026-02-29').ok).toBe(false);
    expect(parsePlainDate('2026-2-1').ok).toBe(false);
  });

  it('does date arithmetic', () => {
    expect(addDays(D('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(D('2026-03-01'), -1)).toBe('2026-02-28');
    expect(daysBetween(D('2026-12-05'), D('2026-12-08'))).toBe(3);
    expect(daysBetween(D('2026-12-08'), D('2026-12-05'))).toBe(-3);
    expect(comparePlainDates(D('2026-12-05'), D('2026-12-08'))).toBe(-1);
    expect(dayOfWeek(D('2026-12-07'))).toBe(1); // a Monday
  });

  it('takes the date in the viewer zone', () => {
    const at = I('2026-12-05T20:00:00Z');
    expect(dateInZone(at, NY)).toBe('2026-12-05');
    expect(dateInZone(at, KOLKATA)).toBe('2026-12-06');
  });
});

describe('zones', () => {
  it('accepts IANA names and canonicalises case', () => {
    expect(parseZone('asia/kolkata')).toEqual({ ok: true, value: 'Asia/Kolkata' });
    expect(parseZone('UTC')).toEqual({ ok: true, value: 'UTC' });
    expect(UTC).toBe('UTC');
  });

  it.each(['+05:30', '-03:00', 'UTC+5', 'GMT-3', 'Mars/Base', '', ' Asia/Kolkata'])(
    'rejects %j',
    (z) => {
      const r = parseZone(z);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('TIME_INVALID_ZONE');
    },
  );

  it('maps whole-hour fixed offsets to flagged Etc zones (POSIX sign inversion)', () => {
    expect(zoneForFixedOffset(300)).toEqual({
      ok: true,
      value: { zone: 'Etc/GMT-5', flagged: true },
    });
    expect(zoneForFixedOffset(-180)).toEqual({
      ok: true,
      value: { zone: 'Etc/GMT+3', flagged: true },
    });
    expect(zoneForFixedOffset(0)).toEqual({ ok: true, value: { zone: 'Etc/GMT', flagged: true } });
  });

  it('refuses offsets no IANA zone can represent', () => {
    for (const m of [330, 1.5, 15 * 60]) {
      const r = zoneForFixedOffset(m);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('TIME_OFFSET_NOT_REPRESENTABLE');
    }
  });
});

describe('local → instant (DST rules, RFC 5545 §3.3.5)', () => {
  const resolve = (local: string, zone: IanaZone) => {
    const r = localToInstant(local, zone);
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  };

  it('normal times are exact and unflagged', () => {
    expect(resolve('2026-07-01T09:00', NY)).toEqual({ instant: '2026-07-01T13:00:00Z' });
    expect(resolve('2026-07-01T09:00', KOLKATA)).toEqual({ instant: '2026-07-01T03:30:00Z' });
  });

  it('a time in a spring-forward gap shifts forward and is flagged (New York)', () => {
    expect(resolve('2026-03-08T02:30', NY)).toEqual({
      instant: '2026-03-08T07:30:00Z',
      adjusted: 'dst-gap',
    });
    expect(toZoned(I('2026-03-08T07:30:00Z'), NY).hour).toBe(3);
  });

  it('a time in a spring-forward gap shifts forward (London)', () => {
    expect(resolve('2026-03-29T01:15', LONDON)).toEqual({
      instant: '2026-03-29T01:15:00Z',
      adjusted: 'dst-gap',
    });
  });

  it('an ambiguous time takes the earlier instant', () => {
    expect(resolve('2026-11-01T01:30', NY)).toEqual({ instant: '2026-11-01T05:30:00Z' });
    expect(resolve('2026-10-25T01:30', LONDON)).toEqual({ instant: '2026-10-25T00:30:00Z' });
  });

  it('handles Lord Howe 30-minute DST', () => {
    // DST starts 2026-10-04 02:00 → 02:30 (+10:30 → +11:00)
    expect(resolve('2026-10-04T02:15', LORD_HOWE)).toEqual({
      instant: '2026-10-03T15:45:00Z',
      adjusted: 'dst-gap',
    });
    // DST ends 2026-04-05 02:00 → 01:30: 01:45 happens twice; earlier = +11:00
    expect(resolve('2026-04-05T01:45', LORD_HOWE)).toEqual({ instant: '2026-04-04T14:45:00Z' });
  });

  it('handles the day Samoa skipped (2011-12-30 did not exist in Apia)', () => {
    const r = resolve('2011-12-30T12:00', APIA);
    expect(r.adjusted).toBe('dst-gap');
    expect(dateInZone(r.instant, APIA)).toBe('2011-12-31');
    expect(addDays(D('2011-12-29'), 1)).toBe('2011-12-30'); // the date still exists as a calendar date
  });

  it('rejects malformed local times', () => {
    expect(localToInstant('2026-03-08 02:30', NY).ok).toBe(false);
    expect(localToInstant('2026-02-30T10:00', NY).ok).toBe(false);
  });

  it('startOfDay is local midnight', () => {
    expect(startOfDay(D('2026-12-05'), KOLKATA)).toBe('2026-12-04T18:30:00Z');
    expect(startOfDay(D('2026-03-08'), NY)).toBe('2026-03-08T05:00:00Z');
  });
});
