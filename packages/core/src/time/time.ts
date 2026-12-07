/**
 * Time (prompt 02 §3). The only module that may import the Temporal polyfill, so switching to
 * native Temporal is a one-file change (prompt 01 §4).
 *
 * Status: interfaces from prompt 01. Prompt 02 implements the helpers, zone validation,
 * durations, windows and `FixedClock`. `SystemClock` lives in the apps, not in core.
 */
import type { Brand } from '../ids/ids.js';

/** An absolute instant: an ISO 8601 UTC string ending in `Z`, e.g. `2026-12-05T09:30:00Z`. */
export type Instant = Brand<string, 'Instant'>;

/** A calendar date, `YYYY-MM-DD`. Calendar periods use exclusive ends. */
export type PlainDate = Brand<string, 'PlainDate'>;

/** A validated IANA time zone name, e.g. `Asia/Kolkata`. Offsets like `+05:30` are not zones. */
export type IanaZone = Brand<string, 'IanaZone'>;

/** A half-open window `[start, end)`. */
export interface Window {
  readonly start: Instant;
  readonly end: Instant;
}

/**
 * The source of "now". Injected into every function that needs the current time; tests use a
 * fixed fake. Never call `Date.now()` in domain code.
 */
export interface Clock {
  now(): Instant;
  zone(): IanaZone;
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Shape check for {@link Instant}. Prompt 02 adds full calendar validation. */
export function isInstantString(value: string): value is Instant {
  return INSTANT.test(value);
}

/** Shape check for {@link PlainDate}. Prompt 02 adds full calendar validation. */
export function isPlainDateString(value: string): value is PlainDate {
  return PLAIN_DATE.test(value);
}
