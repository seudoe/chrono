/**
 * The source of "now" (prompt 01 §5.2, prompt 02 §3). Injected into every function that needs
 * the current time. `SystemClock` lives in the apps (it reads the real time); core ships only the
 * fixed fake used by tests and deterministic tooling.
 */
import { addDuration, type Duration } from './duration.js';
import type { IanaZone, Instant } from './time.js';

export interface Clock {
  now(): Instant;
  /** The user's current zone (for "today", week starts and all-day items). */
  zone(): IanaZone;
}

/** A clock that only moves when told to. */
export interface FixedClock extends Clock {
  set(at: Instant): void;
  setZone(zone: IanaZone): void;
  /** Moves time forward (or back, for a negative duration). */
  advance(by: Duration): void;
}

export function createFixedClock(at: Instant, zone: IanaZone): FixedClock {
  let current = at;
  let currentZone = zone;
  return {
    now: () => current,
    zone: () => currentZone,
    set: (next) => {
      current = next;
    },
    setZone: (next) => {
      currentZone = next;
    },
    advance: (by) => {
      current = addDuration(current, by, currentZone);
    },
  };
}
