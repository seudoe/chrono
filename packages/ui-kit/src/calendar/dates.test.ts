import { addDays, dayOfWeek, daysBetween, type PlainDate } from '@kalends/core';
import { describe, expect, it } from 'vitest';
import {
  dayNumber,
  daysInMonth,
  diffDays,
  fromDayNumber,
  isoWeekNumber,
  isoWeekday,
  monthWeeks,
  plusDays,
  plusMonths,
  startOfWeek,
} from './dates.js';

const d = (s: string): PlainDate => s as PlainDate;

describe('fast plain dates', () => {
  it('agrees with core across leap years, centuries and early years', () => {
    const base = d('1999-12-25');
    for (const date of [
      '0002-01-01',
      '0099-12-31',
      '1900-02-28',
      '2000-02-29',
      '2026-03-08',
      '2100-03-01',
    ].map(d)) {
      expect(fromDayNumber(dayNumber(date))).toBe(date);
      expect(diffDays(base, date)).toBe(daysBetween(base, date));
      expect(isoWeekday(date)).toBe(dayOfWeek(date));
      for (const n of [-400, -1, 1, 31, 366]) expect(plusDays(date, n)).toBe(addDays(date, n));
    }
  });

  it('month lengths, month stepping clamps the day', () => {
    expect([
      daysInMonth(2024, 2),
      daysInMonth(2026, 2),
      daysInMonth(1900, 2),
      daysInMonth(2026, 12),
    ]).toEqual([29, 28, 28, 31]);
    expect(plusMonths(d('2026-01-31'), 1)).toBe('2026-02-28');
    expect(plusMonths(d('2024-03-31'), -1)).toBe('2024-02-29');
    expect(plusMonths(d('2026-11-15'), 14)).toBe('2028-01-15');
  });

  it('week starts and month grids follow the week-start setting', () => {
    // 2026-03-10 is a Tuesday.
    expect(startOfWeek(d('2026-03-10'), 1)).toBe('2026-03-09');
    expect(startOfWeek(d('2026-03-10'), 7)).toBe('2026-03-08');
    expect(startOfWeek(d('2026-03-10'), 6)).toBe('2026-03-07');
    // March 2026 starts on a Sunday.
    expect(monthWeeks(d('2026-03-10'), 1)).toHaveLength(6);
    expect(monthWeeks(d('2026-03-10'), 1)[0]).toBe('2026-02-23');
    expect(monthWeeks(d('2026-03-10'), 7)[0]).toBe('2026-03-01');
    expect(monthWeeks(d('2026-03-10'), 7, false)).toHaveLength(5);
    // February 2026 starts on a Sunday: exactly 4 weeks with a Sunday start.
    expect(monthWeeks(d('2026-02-01'), 7, false)).toHaveLength(4);
  });

  it('ISO week numbers', () => {
    expect(isoWeekNumber(d('2026-01-01'))).toBe(1);
    expect(isoWeekNumber(d('2027-01-01'))).toBe(53);
    expect(isoWeekNumber(d('2024-12-30'))).toBe(1);
    expect(isoWeekNumber(d('2026-03-10'))).toBe(11);
  });
});
