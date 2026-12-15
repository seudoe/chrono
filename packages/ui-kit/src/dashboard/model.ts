import type { Status } from '@kalends/core';

/**
 * Dashboard data shapes (prompt 03 §5.3). They are ui-kit-local (decision N36) because
 * `@kalends/core` has no counters or tracker-progress model yet: the app computes these values
 * from core state and passes them in.
 */

/** The five counters, in display order. */
export const COUNTER_KINDS = ['now', 'active', 'upcoming', 'overdue', 'today'] as const;
export type CounterKind = (typeof COUNTER_KINDS)[number];
export type Counters = Readonly<Record<CounterKind, number>>;

/** An item a tracker links to (decision A7: trackers link items, they do not contain them). */
export interface TrackerLinkedItem {
  readonly id: string;
  readonly title: string;
  readonly status: Status;
  /** Already formatted for display ("Tue 14 Jan"). The app owns zones and formats. */
  readonly when?: string | undefined;
  /** The link's role ("Admit card"). */
  readonly role?: string | undefined;
}

const DONE: ReadonlySet<Status> = new Set<Status>(['completed']);
const CLOSED: ReadonlySet<Status> = new Set<Status>(['completed', 'cancelled', 'missed']);

/** Completed items over the items still counted (cancelled ones drop out of the total). */
export function trackerProgress(items: readonly TrackerLinkedItem[]): {
  done: number;
  total: number;
} {
  const counted = items.filter((i) => i.status !== 'cancelled');
  return { done: counted.filter((i) => DONE.has(i.status)).length, total: counted.length };
}

/** The first linked item that is still open, in the order given (the app sorts by time). */
export function nextTrackerItem(
  items: readonly TrackerLinkedItem[],
): TrackerLinkedItem | undefined {
  return items.find((i) => !CLOSED.has(i.status));
}
