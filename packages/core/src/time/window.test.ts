import { describe, expect, it } from 'vitest';
import type { IanaZone, Instant, PlainDate, Window } from './index.js';
import {
  createFixedClock,
  datesToWindow,
  intervalOverlaps,
  makeWindow,
  momentInWindow,
  periodOverlaps,
  windowToDates,
} from './index.js';

const NY = 'America/New_York' as IanaZone;
const KOLKATA = 'Asia/Kolkata' as IanaZone;
const I = (s: string) => s as Instant;
const D = (s: string) => s as PlainDate;
const w: Window = { start: I('2026-12-05T00:00:00Z'), end: I('2026-12-06T00:00:00Z') };

describe('windows are half-open [start, end)', () => {
  it('makeWindow requires end > start', () => {
    expect(makeWindow(w.start, w.end)).toEqual({ ok: true, value: w });
    const r = makeWindow(w.end, w.end);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('TIME_INVALID_WINDOW');
  });

  it('interval overlap excludes touching edges', () => {
    expect(intervalOverlaps(w, I('2026-12-04T23:00:00Z'), I('2026-12-05T00:00:00Z'))).toBe(false);
    expect(intervalOverlaps(w, I('2026-12-06T00:00:00Z'), I('2026-12-06T01:00:00Z'))).toBe(false);
    expect(intervalOverlaps(w, I('2026-12-04T23:00:00Z'), I('2026-12-05T00:00:00.001Z'))).toBe(
      true,
    );
    expect(intervalOverlaps(w, I('2026-12-04T00:00:00Z'), I('2026-12-07T00:00:00Z'))).toBe(true);
  });

  it('a moment is in [start, end)', () => {
    expect(momentInWindow(w, w.start)).toBe(true);
    expect(momentInWindow(w, w.end)).toBe(false);
  });
});

describe('calendar periods overlap by date in the viewer zone', () => {
  it('converts windows to dates; a window ending at local midnight excludes that day', () => {
    const nyDay: Window = { start: I('2026-12-05T05:00:00Z'), end: I('2026-12-06T05:00:00Z') };
    expect(windowToDates(nyDay, NY)).toEqual({ startDate: '2026-12-05', endDate: '2026-12-06' });
    expect(windowToDates({ start: nyDay.start, end: I('2026-12-06T05:00:00.001Z') }, NY)).toEqual({
      startDate: '2026-12-05',
      endDate: '2026-12-07',
    });
  });

  it('exclusive end: Dec 5 → Dec 8 covers 5, 6, 7 only', () => {
    const period = { startDate: D('2026-12-05'), endDate: D('2026-12-08') };
    const day = (date: string) =>
      datesToWindow({ startDate: D(date), endDate: D(addOne(date)) }, NY);
    expect(periodOverlaps(day('2026-12-04'), period, NY)).toBe(false);
    expect(periodOverlaps(day('2026-12-05'), period, NY)).toBe(true);
    expect(periodOverlaps(day('2026-12-07'), period, NY)).toBe(true);
    expect(periodOverlaps(day('2026-12-08'), period, NY)).toBe(false);
  });

  it('the same instant window maps to different dates for different viewers', () => {
    const late = { start: I('2026-12-05T20:00:00Z'), end: I('2026-12-05T21:00:00Z') };
    const dec6 = { startDate: D('2026-12-06'), endDate: D('2026-12-07') };
    expect(periodOverlaps(late, dec6, NY)).toBe(false);
    expect(periodOverlaps(late, dec6, KOLKATA)).toBe(true);
  });
});

describe('FixedClock', () => {
  it('only moves when told', () => {
    const clock = createFixedClock(I('2026-03-07T17:00:00Z'), NY);
    expect(clock.now()).toBe('2026-03-07T17:00:00Z');
    clock.advance('P1D' as never);
    expect(clock.now()).toBe('2026-03-08T16:00:00Z');
    clock.set(I('2026-01-01T00:00:00Z'));
    clock.setZone(KOLKATA);
    expect(clock.now()).toBe('2026-01-01T00:00:00Z');
    expect(clock.zone()).toBe('Asia/Kolkata');
  });
});

function addOne(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${String(y)}-${String(m).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
}
