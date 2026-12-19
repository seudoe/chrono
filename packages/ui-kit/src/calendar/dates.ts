import type { PlainDate } from '@synqroy/core';

/*
 * Fast plain-date arithmetic for rendering (prompt 03 §5). Views touch thousands of dates per
 * render; the Temporal polyfill costs microseconds per call, these cost nanoseconds. Zone logic
 * stays in `@synqroy/core` (instants → dates happen once, in `toCalendarEntry`). Years 0000–9999.
 */

const MS_PER_DAY = 86_400_000;

/** Epoch milliseconds of midnight UTC on y-m-d (years 0–99 included, unlike `Date.UTC`). */
function utcMs(y: number, m: number, d: number): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getTime();
}

/** Days since 1970-01-01. */
export function dayNumber(date: PlainDate): number {
  return Math.round(
    utcMs(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))) /
      MS_PER_DAY,
  );
}

export function fromDayNumber(n: number): PlainDate {
  const d = new Date(n * MS_PER_DAY);
  const y = d.getUTCFullYear();
  return `${String(y).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}` as PlainDate;
}

export const plusDays = (date: PlainDate, days: number): PlainDate =>
  fromDayNumber(dayNumber(date) + days);

export const diffDays = (a: PlainDate, b: PlainDate): number => dayNumber(b) - dayNumber(a);

/** ISO weekday: Monday = 1 … Sunday = 7. */
export const isoWeekday = (date: PlainDate): number => ((((dayNumber(date) + 3) % 7) + 7) % 7) + 1;

/** The first day of the week containing `date`, for a week starting on `weekStart` (ISO). */
export function startOfWeek(date: PlainDate, weekStart: number): PlainDate {
  const back = (isoWeekday(date) - weekStart + 7) % 7;
  return plusDays(date, -back);
}

export const yearOf = (date: PlainDate): number => Number(date.slice(0, 4));
export const monthOf = (date: PlainDate): number => Number(date.slice(5, 7));
export const dayOf = (date: PlainDate): number => Number(date.slice(8, 10));

export const makeDate = (y: number, m: number, d: number): PlainDate =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` as PlainDate;

export function daysInMonth(y: number, m: number): number {
  return Math.round((utcMs(y, m + 1, 1) - utcMs(y, m, 1)) / MS_PER_DAY);
}

export const startOfMonth = (date: PlainDate): PlainDate =>
  makeDate(yearOf(date), monthOf(date), 1);

/** Adds months, clamping the day to the target month's length (31 Jan + 1 month = 28/29 Feb). */
export function plusMonths(date: PlainDate, months: number): PlainDate {
  const total = yearOf(date) * 12 + monthOf(date) - 1 + months;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  return makeDate(y, m, Math.min(dayOf(date), daysInMonth(y, m)));
}

/**
 * The weeks shown for the month containing `date`: the first starts on or before the 1st.
 * `fixedWeeks` always gives 6 rows (stable layout); otherwise 4–6.
 */
export function monthWeeks(date: PlainDate, weekStart: number, fixedWeeks = true): PlainDate[] {
  const first = startOfMonth(date);
  const start = startOfWeek(first, weekStart);
  const last = makeDate(yearOf(date), monthOf(date), daysInMonth(yearOf(date), monthOf(date)));
  const count = fixedWeeks ? 6 : Math.ceil((diffDays(start, last) + 1) / 7);
  return Array.from({ length: count }, (_, i) => plusDays(start, i * 7));
}

/** ISO 8601 week number (weeks start Monday; week 1 holds the first Thursday). */
export function isoWeekNumber(date: PlainDate): number {
  const thursday = plusDays(date, 4 - isoWeekday(date));
  const jan1 = makeDate(yearOf(thursday), 1, 1);
  return Math.floor(diffDays(jan1, thursday) / 7) + 1;
}
