import { describe, expect, it } from 'vitest';
import type { Duration, ExactDuration, IanaZone, Instant } from './index.js';
import {
  addDuration,
  durationKind,
  exactDurationFromMs,
  exactDurationMs,
  isNegativeDuration,
  negateDuration,
  parseDuration,
  parseExactDuration,
} from './index.js';

const NY = 'America/New_York' as IanaZone;
const LORD_HOWE = 'Australia/Lord_Howe' as IanaZone;
const I = (s: string) => s as Instant;
const d = (s: string) => s as Duration;

describe('durations', () => {
  it('parses and canonicalises', () => {
    expect(parseDuration('PT90M')).toEqual({ ok: true, value: 'PT90M' });
    expect(parseDuration('-PT15M')).toEqual({ ok: true, value: '-PT15M' });
    expect(parseDuration('P1D')).toEqual({ ok: true, value: 'P1D' });
    expect(parseDuration('1 hour').ok).toBe(false);
    expect(parseDuration('PT0.0000001S').ok).toBe(false);
  });

  it('classifies exact, calendar and mixed', () => {
    expect(durationKind(d('PT34H'))).toBe('exact');
    expect(durationKind(d('PT0.5S'))).toBe('exact');
    expect(durationKind(d('P1W'))).toBe('calendar');
    expect(durationKind(d('P1M'))).toBe('calendar');
    expect(durationKind(d('P1DT2H'))).toBe('mixed');
  });

  it('parseExactDuration rejects calendar parts', () => {
    expect(parseExactDuration('PT34H')).toEqual({ ok: true, value: 'PT34H' });
    const r = parseExactDuration('P1D');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('TIME_DURATION_NOT_EXACT');
    expect(parseExactDuration('nope').ok).toBe(false);
  });

  it('converts exact durations to and from ms', () => {
    expect(exactDurationMs('PT1H30M' as ExactDuration)).toBe(5_400_000);
    expect(exactDurationMs('-PT15M' as ExactDuration)).toBe(-900_000);
    expect(exactDurationFromMs(122_400_000)).toBe('PT34H');
  });

  it('negates', () => {
    expect(negateDuration(d('PT15M'))).toBe('-PT15M');
    expect(isNegativeDuration(d('-PT15M'))).toBe(true);
    expect(isNegativeDuration(d('PT15M'))).toBe(false);
  });
});

describe('P1D is not PT24H across DST (prompt 02 §3)', () => {
  const noonBeforeSpring = I('2026-03-07T17:00:00Z'); // 12:00 EST

  it('P1D keeps the wall clock: 23 hours later on the spring-forward day', () => {
    expect(addDuration(noonBeforeSpring, d('P1D'), NY)).toBe('2026-03-08T16:00:00Z'); // 12:00 EDT
  });

  it('PT24H is absolute: 13:00 local on the next day', () => {
    expect(addDuration(noonBeforeSpring, d('PT24H'), NY)).toBe('2026-03-08T17:00:00Z');
  });

  it('P1D is 25 hours on the fall-back day', () => {
    expect(addDuration(I('2026-10-31T16:00:00Z'), d('P1D'), NY)).toBe('2026-11-01T17:00:00Z');
  });

  it('P1D is 23.5 hours across the Lord Howe 30-minute change', () => {
    const before = I('2026-10-03T01:30:00Z'); // 12:00 +10:30
    expect(addDuration(before, d('P1D'), LORD_HOWE)).toBe('2026-10-04T01:00:00Z'); // 12:00 +11:00
  });

  it('negative relative offsets (alerts) subtract', () => {
    expect(addDuration(I('2026-03-08T16:00:00Z'), d('-P1D'), NY)).toBe('2026-03-07T17:00:00Z');
    expect(addDuration(I('2026-03-08T16:00:00Z'), d('-PT15M'), NY)).toBe('2026-03-08T15:45:00Z');
  });
});
