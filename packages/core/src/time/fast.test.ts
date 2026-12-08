/**
 * Differential tests: the allocation-free calendar math and the cached zone rules must agree with
 * Temporal everywhere, including Lord Howe's 30-minute DST and the day Samoa skipped.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  civilFromDays,
  daysFromCivil,
  daysInMonth,
  daysInYear,
  formatDate,
  isLeapYear,
  parseDateToDays,
  weekdayOf,
} from './civil.js';
import { Temporal } from './temporal.js';
import { instantFromEpochMs, instantToEpochMs } from './time.js';
import { clearZoneCache, localMsToUtc, offsetAt, utcToLocalMs } from './zone-rules.js';

const ZONES = [
  'America/New_York',
  'Europe/London',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Apia',
  'America/Sao_Paulo',
  'Pacific/Chatham',
  'UTC',
];
const MIN = Date.UTC(1900, 0, 1);
const MAX = Date.UTC(2100, 0, 1);

describe('civil date math (vs Temporal)', () => {
  it('round-trips and matches Temporal for random days', () => {
    fc.assert(
      fc.property(fc.integer({ min: -800_000, max: 800_000 }), (days) => {
        const c = civilFromDays(days);
        const t = Temporal.PlainDate.from('1970-01-01').add({ days });
        return (
          c.y === t.year &&
          c.m === t.month &&
          c.d === t.day &&
          daysFromCivil(c.y, c.m, c.d) === days &&
          weekdayOf(days) === t.dayOfWeek &&
          daysInMonth(c.y, c.m) === t.daysInMonth &&
          daysInYear(c.y) === t.daysInYear
        );
      }),
      { numRuns: 2000 },
    );
  });

  it('formats and parses dates', () => {
    expect(formatDate(0)).toBe('1970-01-01');
    expect(formatDate(daysFromCivil(2028, 2, 29))).toBe('2028-02-29');
    expect(formatDate(daysFromCivil(12345, 1, 1))).toBe('+012345-01-01');
    expect(formatDate(daysFromCivil(-5, 1, 1))).toBe('-000005-01-01');
    expect(parseDateToDays('2026-12-07')).toBe(daysFromCivil(2026, 12, 7));
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(weekdayOf(-1)).toBe(3); // 1969-12-31 was a Wednesday
  });
});

describe('zone rules (vs Temporal)', () => {
  it('offsetAt matches Temporal at random instants', () => {
    clearZoneCache();
    fc.assert(
      fc.property(fc.constantFrom(...ZONES), fc.integer({ min: MIN, max: MAX }), (zone, ms) => {
        const expected =
          Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(zone).offsetNanoseconds /
          1e6;
        return offsetAt(zone, ms) === expected && utcToLocalMs(zone, ms) === ms + expected;
      }),
      { numRuns: 3000 },
    );
  });

  it('offsetAt is exact right at transitions', () => {
    for (const zone of ZONES) {
      let zdt = Temporal.Instant.fromEpochMilliseconds(Date.UTC(2010, 0, 1)).toZonedDateTimeISO(
        zone,
      );
      for (let i = 0; i < 12; i++) {
        const next = zdt.getTimeZoneTransition('next');
        if (next === null) break;
        const t = next.epochMilliseconds;
        expect(offsetAt(zone, t)).toBe(next.offsetNanoseconds / 1e6);
        expect(offsetAt(zone, t - 1)).toBe(zdt.offsetNanoseconds / 1e6);
        zdt = next;
      }
    }
  });

  it('localMsToUtc matches Temporal disambiguation "compatible" (gap forward, overlap earlier)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ZONES),
        fc.integer({ min: MIN / 60_000, max: MAX / 60_000 }).map((m) => m * 60_000),
        (zone, localMs) => {
          const c = civilFromDays(Math.floor(localMs / 86_400_000));
          const msOfDay = localMs - Math.floor(localMs / 86_400_000) * 86_400_000;
          const pdt = Temporal.PlainDateTime.from({
            year: c.y,
            month: c.m,
            day: c.d,
            hour: Math.floor(msOfDay / 3_600_000),
            minute: Math.floor((msOfDay % 3_600_000) / 60_000),
          });
          const zdt = pdt.toZonedDateTime(zone, { disambiguation: 'compatible' });
          const gap = Temporal.PlainDateTime.compare(zdt.toPlainDateTime(), pdt) !== 0;
          const r = localMsToUtc(zone, localMs);
          return r.epochMs === zdt.epochMilliseconds && r.gap === gap;
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('handles the known hard cases exactly', () => {
    const local = (s: string) => Date.parse(`${s}Z`);
    expect(localMsToUtc('America/New_York', local('2026-03-08T02:30:00'))).toEqual({
      epochMs: Date.parse('2026-03-08T07:30:00Z'),
      gap: true,
    });
    expect(localMsToUtc('America/New_York', local('2026-11-01T01:30:00'))).toEqual({
      epochMs: Date.parse('2026-11-01T05:30:00Z'),
      gap: false,
    });
    expect(localMsToUtc('Australia/Lord_Howe', local('2026-10-04T02:15:00'))).toEqual({
      epochMs: Date.parse('2026-10-03T15:45:00Z'),
      gap: true,
    });
    const apia = localMsToUtc('Pacific/Apia', local('2011-12-30T12:00:00'));
    expect(apia.gap).toBe(true);
    expect(apia.epochMs).toBe(Date.parse('2011-12-30T22:00:00Z')); // = Dec 31 12:00 local
  });
});

describe('instant fast paths (vs Temporal)', () => {
  const range = { min: -62_198_755_200_000, max: 253_433_923_200_000 }; // -0001-01-01 … 10000-01-02

  it('instantFromEpochMs prints exactly what Temporal prints', () => {
    fc.assert(
      fc.property(fc.integer(range), (ms) => {
        expect(instantFromEpochMs(ms)).toBe(Temporal.Instant.fromEpochMilliseconds(ms).toString());
      }),
      { numRuns: 5000 },
    );
    for (const ms of [0, 1, 10, 100, 999, -1, 86_399_999, 951_782_400_000]) {
      expect(instantFromEpochMs(ms)).toBe(Temporal.Instant.fromEpochMilliseconds(ms).toString());
    }
  });

  it('instantToEpochMs inverts it, and agrees with Temporal', () => {
    fc.assert(
      fc.property(fc.integer(range), (ms) => {
        const s = instantFromEpochMs(ms);
        expect(instantToEpochMs(s)).toBe(ms);
        expect(instantToEpochMs(s)).toBe(Temporal.Instant.from(s).epochMilliseconds);
      }),
      { numRuns: 5000 },
    );
  });

  it('sequential formatting (memoised day/time paths) matches Temporal', () => {
    const from = Temporal.Instant.from('2026-01-01T00:00:00Z').epochMilliseconds;
    const to = Temporal.Instant.from('2030-01-01T00:00:00Z').epochMilliseconds;
    for (let ms = from; ms < to; ms += 37 * 60_000) {
      expect(instantFromEpochMs(ms)).toBe(Temporal.Instant.fromEpochMilliseconds(ms).toString());
    }
    for (const ms of [from + 5, from + 5, from + 86_400_000 * 3 + 5, from + 1]) {
      expect(instantFromEpochMs(ms)).toBe(Temporal.Instant.fromEpochMilliseconds(ms).toString());
    }
  });

  it('non-canonical or malformed strings take the Temporal path', () => {
    expect(instantToEpochMs('2026-06-01T12:00:00+00:00' as never)).toBe(1_780_315_200_000);
    expect(() => instantToEpochMs('2026-1x-01T00:00:00Z' as never)).toThrow();
  });

  it('falls back to Temporal outside years 0000–9999', () => {
    const far = 8_640_000_000_000_000;
    expect(instantFromEpochMs(far)).toBe('+275760-09-13T00:00:00Z');
    expect(instantToEpochMs(instantFromEpochMs(-far))).toBe(-far);
    expect(() => instantFromEpochMs(0.5)).toThrow();
  });
});
