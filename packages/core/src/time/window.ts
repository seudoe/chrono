/**
 * Half-open windows `[start, end)` and overlap rules (prompt 02 §3).
 *
 * - An interval overlaps a window if `start < window.end && end > window.start`.
 * - A moment overlaps if `window.start <= at < window.end`.
 * - A calendar period `[startDate, endDate)` overlaps a timed window after converting the window
 *   to dates **in the viewer's zone**.
 */
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import {
  addDays,
  compareInstants,
  comparePlainDates,
  dateInZone,
  startOfDay,
  type IanaZone,
  type Instant,
  type PlainDate,
} from './time.js';

/** A half-open window `[start, end)`. */
export interface Window {
  readonly start: Instant;
  readonly end: Instant;
}

/** A half-open date range `[startDate, endDate)`. */
export interface DateRange {
  readonly startDate: PlainDate;
  readonly endDate: PlainDate;
}

/**
 * Builds a window; `end` must be after `start`.
 *
 * Errors: `TIME_INVALID_WINDOW`.
 */
export function makeWindow(
  start: Instant,
  end: Instant,
): Result<Window, DomainError<'TIME_INVALID_WINDOW'>> {
  if (compareInstants(end, start) <= 0) {
    return err(
      domainError('TIME_INVALID_WINDOW', 'A window must end after it starts.', { start, end }),
    );
  }
  return ok({ start, end });
}

/** Does the interval `[start, end)` overlap the window? */
export function intervalOverlaps(window: Window, start: Instant, end: Instant): boolean {
  return compareInstants(start, window.end) < 0 && compareInstants(end, window.start) > 0;
}

/** Does the moment `at` fall in the window? */
export function momentInWindow(window: Window, at: Instant): boolean {
  return compareInstants(window.start, at) <= 0 && compareInstants(at, window.end) < 0;
}

/**
 * The dates a timed window touches, as seen in `zone`, as a half-open range. A window ending
 * exactly at local midnight does not include that day.
 */
export function windowToDates(window: Window, zone: IanaZone): DateRange {
  const startDate = dateInZone(window.start, zone);
  const lastDate = dateInZone(window.end, zone);
  const endsAtMidnight = compareInstants(startOfDay(lastDate, zone), window.end) === 0;
  return { startDate, endDate: endsAtMidnight ? lastDate : addDays(lastDate, 1) };
}

/** Does the calendar period overlap the window, as seen in the viewer's zone? */
export function periodOverlaps(window: Window, period: DateRange, viewerZone: IanaZone): boolean {
  const w = windowToDates(window, viewerZone);
  return (
    comparePlainDates(period.startDate, w.endDate) < 0 &&
    comparePlainDates(period.endDate, w.startDate) > 0
  );
}

/** The instant window covering a date range in `zone` (start of first day to start of the day after). */
export function datesToWindow(range: DateRange, zone: IanaZone): Window {
  return { start: startOfDay(range.startDate, zone), end: startOfDay(range.endDate, zone) };
}
