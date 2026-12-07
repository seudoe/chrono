/**
 * ISO 8601 durations (prompt 02 §3).
 *
 * - **Exact** durations contain only hours, minutes and seconds (`PT15M`, `-PT1H30M`). They are
 *   absolute time: adding one never looks at the wall clock.
 * - **Calendar** durations contain years, months, weeks or days (`P1D`, `P1M`). Adding one moves
 *   the wall-clock date in the item's zone, so `P1D` across a DST change is 23 or 25 hours.
 * - **Mixed** durations (`P1DT2H`) apply the calendar part on the wall clock, then the exact part
 *   in absolute time (RFC 5545 §3.3.6 and Temporal semantics).
 */
import type { Brand } from '../ids/ids.js';
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { Temporal } from './temporal.js';
import { fromZoned, toZoned, type IanaZone, type Instant } from './time.js';

/** A canonical ISO 8601 duration string, e.g. `PT15M`, `-P1D`. */
export type Duration = Brand<string, 'Duration'>;

/** A {@link Duration} with no year/month/week/day part. */
export type ExactDuration = Duration & Brand<string, 'ExactDuration'>;

export type DurationKind = 'exact' | 'calendar' | 'mixed';

type ParseError = DomainError<'TIME_INVALID_DURATION'>;

function toTemporal(d: string): Temporal.Duration {
  return Temporal.Duration.from(d);
}

/** Classifies a parsed duration. */
export function durationKind(d: Duration): DurationKind {
  const t = toTemporal(d);
  const calendar = t.years !== 0 || t.months !== 0 || t.weeks !== 0 || t.days !== 0;
  const exact =
    t.hours !== 0 ||
    t.minutes !== 0 ||
    t.seconds !== 0 ||
    t.milliseconds !== 0 ||
    t.microseconds !== 0 ||
    t.nanoseconds !== 0;
  if (calendar && exact) return 'mixed';
  return calendar ? 'calendar' : 'exact';
}

/**
 * Parses an ISO 8601 duration and returns its canonical form. Sub-millisecond parts are rejected.
 *
 * Errors: `TIME_INVALID_DURATION`.
 */
export function parseDuration(value: string): Result<Duration, ParseError> {
  try {
    const t = toTemporal(value);
    if (t.microseconds !== 0 || t.nanoseconds !== 0) {
      return err(
        domainError('TIME_INVALID_DURATION', 'Durations have millisecond precision.', { value }),
      );
    }
    return ok(t.toString() as Duration);
  } catch {
    return err(domainError('TIME_INVALID_DURATION', 'Not an ISO 8601 duration.', { value }));
  }
}

/**
 * Parses a duration that must be exact (hours/minutes/seconds only).
 *
 * Errors: `TIME_INVALID_DURATION`, `TIME_DURATION_NOT_EXACT`.
 */
export function parseExactDuration(
  value: string,
): Result<ExactDuration, ParseError | DomainError<'TIME_DURATION_NOT_EXACT'>> {
  const parsed = parseDuration(value);
  if (!parsed.ok) return parsed;
  if (durationKind(parsed.value) !== 'exact') {
    return err(
      domainError(
        'TIME_DURATION_NOT_EXACT',
        'Use hours and minutes (e.g. PT34H), not days or months.',
        {
          value,
        },
      ),
    );
  }
  return ok(parsed.value as ExactDuration);
}

/** Milliseconds in an exact duration (negative for negative durations). */
export function exactDurationMs(d: ExactDuration): number {
  return toTemporal(d).total({ unit: 'millisecond' });
}

/** Builds an exact duration from milliseconds. */
export function exactDurationFromMs(ms: number): ExactDuration {
  return Temporal.Duration.from({ milliseconds: ms })
    .round({ largestUnit: 'hour' })
    .toString() as ExactDuration;
}

/** Negates a duration (`PT15M` → `-PT15M`). */
export function negateDuration(d: Duration): Duration {
  return toTemporal(d).negated().toString() as Duration;
}

/** True when the duration is negative. */
export function isNegativeDuration(d: Duration): boolean {
  return toTemporal(d).sign < 0;
}

/**
 * Adds a duration to an instant. Calendar parts move the wall clock in `zone`; exact parts are
 * absolute. For an exact duration the zone is irrelevant.
 *
 * @example addDuration('2026-03-07T17:00:00Z', 'P1D', 'America/New_York') // 2026-03-08T16:00:00Z (23 h later)
 */
export function addDuration(instant: Instant, d: Duration, zone: IanaZone): Instant {
  return fromZoned(toZoned(instant, zone).add(toTemporal(d)));
}
