/**
 * Alert policy (prompt 02 §7): the user-editable rules that turn an item's priority into
 * automatic alerts.
 */
import { parseDuration, type Duration } from '../time/duration.js';
import type { Priority } from '../model/item.js';

/** One automatic alert for a timed item: `offset` from the anchor (negative = before). */
export interface TimedPolicyEntry {
  readonly offset: Duration;
  readonly persistent?: boolean;
}

/** One automatic alert for an all-day item: at `time` local, `daysBefore` days before the start date. */
export interface AllDayPolicyEntry {
  readonly daysBefore: number;
  readonly persistent?: boolean;
}

export interface PriorityPolicy {
  readonly timed: readonly TimedPolicyEntry[];
  readonly allDay: readonly AllDayPolicyEntry[];
}

export interface AlertPolicy {
  /** Local time of day for all-day alerts, `HH:mm`. */
  readonly allDayTime: string;
  /** Rules by priority (0 and 1 have none unless set). */
  readonly byPriority: Readonly<Partial<Record<Priority, PriorityPolicy>>>;
}

const d = (s: string): Duration => {
  const r = parseDuration(s);
  if (!r.ok) throw new Error(`bad default policy duration ${s}`);
  return r.value;
};

/** The default policy from prompt 02 §7. */
export const defaultAlertPolicy: AlertPolicy = {
  allDayTime: '09:00',
  byPriority: {
    2: { timed: [{ offset: d('-PT15M') }], allDay: [{ daysBefore: 0 }] },
    3: {
      timed: [{ offset: d('-PT1H') }, { offset: d('-PT15M') }],
      allDay: [{ daysBefore: 1 }, { daysBefore: 0 }],
    },
    4: {
      timed: [
        { offset: d('-P1D') },
        { offset: d('-PT1H') },
        { offset: d('-PT15M') },
        { offset: d('PT0S'), persistent: true },
      ],
      allDay: [{ daysBefore: 1 }, { daysBefore: 0, persistent: true }],
    },
  },
};
