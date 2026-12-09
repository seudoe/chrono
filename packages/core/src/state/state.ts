/**
 * Computed state (prompt 02 §11): upcoming / ongoing / past / overdue are derived from the
 * clock, never stored.
 */
import type { DirectoryId } from '../ids/ids.js';
import type { Item } from '../model/item.js';
import {
  addDays,
  comparePlainDates,
  compareInstants,
  dateInZone,
  instantFromEpochMs,
  instantToEpochMs,
  startOfDay,
  type IanaZone,
  type Instant,
} from '../time/time.js';
import { exactDurationMs } from '../time/duration.js';
import type { ExactDuration } from '../time/duration.js';
import type { TreeSnapshot } from '../tree/tree.js';
import { descendants } from '../tree/tree.js';

/** What state functions need from an item (an occurrence is an item). */
export type StateItem = Pick<Item, 'temporal' | 'status' | 'semanticType'>;

export interface TemporalState {
  readonly state: 'upcoming' | 'ongoing' | 'past';
  readonly overdue: boolean;
}

const PENDING = new Set<Item['status']>(['planned', 'in_progress', 'awaiting_update']);

/** True for a status that is still open (not completed, cancelled or missed). */
export function isPending(status: Item['status']): boolean {
  return PENDING.has(status);
}

/** The instant an item's time ends (`at` for a moment). Calendar periods have none. */
function endOf(t: Item['temporal']): Instant | undefined {
  if (t.shape === 'moment') return t.at;
  if (t.shape === 'interval') return t.end;
  return undefined;
}

/**
 * Where an item (or one occurrence of a series) sits relative to `now`. `zone` (the viewer's)
 * decides which day a calendar period is on. `overdue`: a deadline or task, still pending,
 * whose time has passed.
 */
export function temporalState(item: StateItem, now: Instant, zone: IanaZone): TemporalState {
  const t = item.temporal;
  let state: TemporalState['state'];
  let passed: boolean;
  if (t.shape === 'moment') {
    state = compareInstants(t.at, now) > 0 ? 'upcoming' : 'past';
    passed = state === 'past';
  } else if (t.shape === 'interval') {
    if (compareInstants(t.start, now) > 0) state = 'upcoming';
    else if (compareInstants(t.end, now) > 0) state = 'ongoing';
    else state = 'past';
    passed = state === 'past';
  } else {
    const today = dateInZone(now, zone);
    if (comparePlainDates(t.startDate, today) > 0) state = 'upcoming';
    else if (comparePlainDates(t.endDate, today) > 0) state = 'ongoing';
    else state = 'past';
    passed = state === 'past';
  }
  const overdue =
    passed &&
    (item.semanticType === 'deadline' || item.semanticType === 'task') &&
    isPending(item.status);
  return { state, overdue };
}

export interface CounterSettings {
  /** Deadlines due within this many days count as upcoming (default 7). */
  readonly deadlineHorizonDays?: number;
}

export interface Counters {
  readonly happeningNow: number;
  readonly activeCommitments: number;
  readonly upcomingDeadlines: number;
  readonly overdue: number;
  readonly today: number;
}

/** Which directories count: all of them, or an expanded set (descendants already included). */
export type CounterSelection =
  'all' | { readonly dirs: ReadonlySet<DirectoryId>; readonly includeRoot: boolean };

/** Expands checked directories to include descendants (chat 1.b). */
export function selectionClosure(
  tree: TreeSnapshot,
  checked: readonly DirectoryId[],
  includeRoot = true,
): CounterSelection {
  const dirs = new Set<DirectoryId>();
  for (const id of checked) {
    dirs.add(id);
    for (const d of descendants(tree, id)) dirs.add(d);
  }
  return { dirs, includeRoot };
}

export type CounterItem = StateItem & Pick<Item, 'directoryId'>;

const inSelection = (item: CounterItem, sel: CounterSelection): boolean =>
  sel === 'all' || (item.directoryId === null ? sel.includeRoot : sel.dirs.has(item.directoryId));

/**
 * The five dashboard counters over `items` (occurrences around today, plus open trackers and
 * tasks), restricted to the selected directories.
 *
 * - happeningNow: ongoing, not completed or cancelled
 * - activeCommitments: trackers not completed/cancelled, plus tasks in progress
 * - upcomingDeadlines: pending deadlines due within the horizon
 * - overdue: see {@link temporalState}
 * - today: items on today (in `zone`), not cancelled
 */
export function counters(
  items: readonly CounterItem[],
  selection: CounterSelection,
  now: Instant,
  zone: IanaZone,
  settings: CounterSettings = {},
): Counters {
  const horizon = settings.deadlineHorizonDays ?? 7;
  const today = dateInZone(now, zone);
  const until = addDays(today, horizon + 1);
  let happeningNow = 0;
  let activeCommitments = 0;
  let upcomingDeadlines = 0;
  let overdue = 0;
  let todayCount = 0;
  for (const it of items) {
    if (!inSelection(it, selection)) continue;
    const s = temporalState(it, now, zone);
    const open = it.status !== 'completed' && it.status !== 'cancelled';
    if (s.state === 'ongoing' && open) happeningNow++;
    if (
      (it.semanticType === 'tracker' && open) ||
      (it.semanticType === 'task' && it.status === 'in_progress')
    ) {
      activeCommitments++;
    }
    if (s.overdue) overdue++;
    if (it.semanticType === 'deadline' && isPending(it.status) && s.state !== 'past') {
      const due = it.temporal.shape === 'calendar_period' ? it.temporal.startDate : undefined;
      const dueDate = due ?? dateInZone(endOf(it.temporal) ?? now, zone);
      if (comparePlainDates(dueDate, until) < 0) upcomingDeadlines++;
    }
    if (it.status !== 'cancelled' && onDay(it, today, zone)) todayCount++;
  }
  return { happeningNow, activeCommitments, upcomingDeadlines, overdue, today: todayCount };
}

function onDay(item: StateItem, day: ReturnType<typeof dateInZone>, zone: IanaZone): boolean {
  const t = item.temporal;
  const next = addDays(day, 1);
  if (t.shape === 'calendar_period') {
    return comparePlainDates(t.startDate, next) < 0 && comparePlainDates(t.endDate, day) > 0;
  }
  const startDate = dateInZone(t.shape === 'moment' ? t.at : t.start, zone);
  if (t.shape === 'moment') return comparePlainDates(startDate, day) === 0;
  const endDate = dateInZone(t.end, zone);
  // An interval ending exactly at midnight does not touch the next day.
  const endsAtMidnight =
    dateInZone(instantFromEpochMs(instantToEpochMs(t.end) - 1), zone) !== endDate;
  const lastDay = endsAtMidnight ? addDays(endDate, -1) : endDate;
  return comparePlainDates(startDate, next) < 0 && comparePlainDates(lastDay, day) >= 0;
}

export interface Urgency {
  readonly score: number;
  readonly bucket: 'immediate' | 'soon' | 'later' | 'none';
}

const PRIORITY_WEIGHT = [0, 10, 20, 35, 50] as const;
const HOUR = 3_600_000;

/** Ms until the item is due (deadline/task: its end or moment; others: their start). */
function dueIn(item: Item, now: Instant): number | undefined {
  const t = item.temporal;
  const due =
    item.semanticType === 'deadline' || item.semanticType === 'task'
      ? (endOf(t) ?? undefined)
      : t.shape === 'calendar_period'
        ? undefined
        : t.shape === 'moment'
          ? t.at
          : t.start;
  return due === undefined ? undefined : instantToEpochMs(due) - instantToEpochMs(now);
}

/**
 * How pressing an item is, 0–100 (chat 13). Table:
 *
 * | part | points |
 * | --- | --- |
 * | priority none/low/normal/high/critical | 0 / 10 / 20 / 35 / 50 |
 * | due in ≤ 1 h or already late | 40 |
 * | due in ≤ 24 h / ≤ 72 h / ≤ 7 d | 30 / 20 / 10 |
 * | in progress | +5 |
 * | estimated effort larger than the time left | +10 |
 *
 * Completed, cancelled and missed items score 0. Buckets: ≥ 70 immediate, ≥ 45 soon, ≥ 15
 * later, else none.
 */
export function urgency(item: Item, now: Instant): Urgency {
  if (!isPending(item.status)) return { score: 0, bucket: 'none' };
  let score: number = PRIORITY_WEIGHT[item.priority];
  const left = dueIn(item, now);
  if (left !== undefined) {
    if (left <= HOUR) score += 40;
    else if (left <= 24 * HOUR) score += 30;
    else if (left <= 72 * HOUR) score += 20;
    else if (left <= 168 * HOUR) score += 10;
    if (item.estimatedEffort !== undefined && left > 0) {
      const effort = effortMs(item.estimatedEffort);
      if (effort !== undefined && effort > left) score += 10;
    }
  }
  if (item.status === 'in_progress') score += 5;
  score = Math.min(100, score);
  const bucket = score >= 70 ? 'immediate' : score >= 45 ? 'soon' : score >= 15 ? 'later' : 'none';
  return { score, bucket };
}

function effortMs(d: Item['estimatedEffort']): number | undefined {
  if (d === undefined) return undefined;
  try {
    return exactDurationMs(d as ExactDuration);
  } catch {
    return undefined;
  }
}

export interface TrackerProgress {
  readonly total: number;
  readonly completed: number;
  readonly nextItem?: Item;
  /** Whole days since a linked item last changed state. */
  readonly staleDays: number;
}

/**
 * Progress of a tracker over its linked items. Cancelled items don't count. `nextItem` is the
 * earliest open one. Stale = days since the most recent change among the linked items (or the
 * tracker itself when it has none).
 */
export function trackerProgress(
  tracker: Item,
  linked: readonly Item[],
  now: Instant,
): TrackerProgress {
  const counted = linked.filter((i) => i.status !== 'cancelled');
  const open = counted.filter((i) => isPending(i.status)).sort((a, b) => startKey(a) - startKey(b));
  let latest = instantToEpochMs(tracker.updatedAt);
  for (const i of linked) latest = Math.max(latest, instantToEpochMs(i.updatedAt));
  const next = open[0];
  return {
    total: counted.length,
    completed: counted.filter((i) => i.status === 'completed').length,
    ...(next === undefined ? {} : { nextItem: next }),
    staleDays: Math.max(0, Math.floor((instantToEpochMs(now) - latest) / (24 * HOUR))),
  };
}

function startKey(i: Item): number {
  const t = i.temporal;
  if (t.shape === 'moment') return instantToEpochMs(t.at);
  if (t.shape === 'interval') return instantToEpochMs(t.start);
  return instantToEpochMs(startOfDay(t.startDate, 'UTC' as IanaZone));
}
