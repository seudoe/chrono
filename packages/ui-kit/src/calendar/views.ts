import { type PlainDate, UTC } from '@synqroy/core';
import type { Translate } from '../i18n/translator.js';
import {
  dayOf,
  makeDate,
  monthOf,
  monthWeeks,
  plusDays,
  plusMonths,
  startOfMonth,
  startOfWeek,
  yearOf,
} from './dates.js';
import { dateFormat, plainDateToUtc } from './format.js';

export const CALENDAR_VIEWS = ['day', 'week', 'nday', 'month', 'year', 'schedule'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export interface VisibleRange {
  readonly start: PlainDate;
  /** Number of days shown (schedule: the initially loaded window). */
  readonly days: number;
}

/** Days shown by the N-day view: 2–14. */
export const clampNDays = (n: number): number => Math.min(14, Math.max(2, Math.round(n)));

/** The dates a view shows around the selected `date` (UI guide §25.2: the date stays put). */
export function visibleRange(
  view: CalendarView,
  date: PlainDate,
  weekStart: number,
  nDays = 3,
): VisibleRange {
  switch (view) {
    case 'day':
      return { start: date, days: 1 };
    case 'week':
      return { start: startOfWeek(date, weekStart), days: 7 };
    case 'nday':
      return { start: date, days: clampNDays(nDays) };
    case 'month': {
      const weeks = monthWeeks(date, weekStart);
      return { start: weeks[0] ?? date, days: weeks.length * 7 };
    }
    case 'year': {
      const start = makeDate(yearOf(date), 1, 1);
      return { start, days: Math.round(daysIn(yearOf(date))) };
    }
    case 'schedule':
      return { start: date, days: 30 };
  }
}

const daysIn = (y: number): number => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);

/** Previous / next for the toolbar arrows: by the view's own unit. */
export function stepDate(
  view: CalendarView,
  date: PlainDate,
  direction: 1 | -1,
  nDays = 3,
): PlainDate {
  switch (view) {
    case 'day':
      return plusDays(date, direction);
    case 'week':
      return plusDays(date, 7 * direction);
    case 'nday':
      return plusDays(date, clampNDays(nDays) * direction);
    case 'month':
      return plusMonths(date, direction);
    case 'year':
      return plusMonths(date, 12 * direction);
    case 'schedule':
      return plusDays(date, 7 * direction);
  }
}

interface TitleContext {
  readonly locale: string;
}

const MONTH_YEAR: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' };
const FULL_DATE: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};
const RANGE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const YEAR: Intl.DateTimeFormatOptions = { year: 'numeric' };

/**
 * The toolbar's range title, read by a live region when it changes: "Tuesday, 10 March 2026",
 * "9 – 15 Mar 2026", "March 2026", "2026", or "From 10 Mar 2026" for the schedule.
 */
export function rangeTitle(
  view: CalendarView,
  date: PlainDate,
  weekStart: number,
  ctx: TitleContext,
  t: Translate,
  nDays = 3,
): string {
  const f = (o: Intl.DateTimeFormatOptions) => dateFormat({ locale: ctx.locale, zone: UTC }, o);
  switch (view) {
    case 'day':
      return f(FULL_DATE).format(plainDateToUtc(date));
    case 'month':
      return f(MONTH_YEAR).format(plainDateToUtc(startOfMonth(date)));
    case 'year':
      return f(YEAR).format(plainDateToUtc(date));
    case 'schedule':
      return t('calendar.scheduleFrom', { date: f(RANGE).format(plainDateToUtc(date)) });
    case 'week':
    case 'nday': {
      const { start, days } = visibleRange(view, date, weekStart, nDays);
      return f(RANGE).formatRange(plainDateToUtc(start), plainDateToUtc(plusDays(start, days - 1)));
    }
  }
}

/** True when `date` is in the month of `reference` (month grids dim the other days). */
export const sameMonth = (date: PlainDate, reference: PlainDate): boolean =>
  yearOf(date) === yearOf(reference) && monthOf(date) === monthOf(reference);

export const isFirstOfMonth = (date: PlainDate): boolean => dayOf(date) === 1;

/**
 * Date-grid keyboard (APG date grid; month grid, mini calendar, year view): the date focus
 * moves to, or `undefined` when the key isn't handled. ←/→ are already mirrored for RTL.
 */
export function dateGridTarget(
  date: PlainDate,
  key: string,
  shift: boolean,
  weekStart: number,
): PlainDate | undefined {
  switch (key) {
    case 'ArrowLeft':
      return plusDays(date, -1);
    case 'ArrowRight':
      return plusDays(date, 1);
    case 'ArrowUp':
      return plusDays(date, -7);
    case 'ArrowDown':
      return plusDays(date, 7);
    case 'Home':
      return startOfWeek(date, weekStart);
    case 'End':
      return plusDays(startOfWeek(date, weekStart), 6);
    case 'PageUp':
      return plusMonths(date, shift ? -12 : -1);
    case 'PageDown':
      return plusMonths(date, shift ? 12 : 1);
    default:
      return undefined;
  }
}

/** Mirrors ←/→ in right-to-left layouts (visual direction, not date direction). */
export const logicalArrow = (key: string, rtl: boolean): string =>
  !rtl ? key : key === 'ArrowLeft' ? 'ArrowRight' : key === 'ArrowRight' ? 'ArrowLeft' : key;
