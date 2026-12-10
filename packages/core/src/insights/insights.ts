/**
 * Proactive insights (prompt 09 §9): deterministic detectors over expanded occurrences. No AI, no
 * clock of their own and no I/O, so they work offline and are tested with plain tables.
 */
import { busyIntervals, findFreeSlots } from '../availability/availability.js';
import type { Item } from '../model/item.js';
import { isPending, trackerProgress } from '../state/state.js';
import {
  addDays,
  dateInZone,
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  startOfDay,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '../time/time.js';

export const INSIGHT_KINDS = [
  'conflict',
  'overdue',
  'deadline_cluster',
  'missing_prep',
  'overloaded_day',
  'stale_tracker',
  'habit_drop',
] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];

export type InsightAction =
  | {
      readonly kind: 'create_prep';
      readonly title: string;
      readonly start: Instant;
      readonly end: Instant;
    }
  | { readonly kind: 'complete'; readonly itemId: string; readonly recurrenceId?: string }
  | { readonly kind: 'open_day'; readonly date: PlainDate };

export interface Insight {
  /** The same problem keeps the same id. */
  readonly id: string;
  /** Changes when the items behind it change, which brings a dismissed insight back. */
  readonly stamp: string;
  readonly kind: InsightKind;
  readonly severity: 'high' | 'medium' | 'low';
  readonly title: string;
  readonly body: string;
  readonly itemIds: readonly string[];
  readonly action?: InsightAction & { readonly label: string };
}

/** One occurrence; `item.temporal` is the occurrence's own time. */
export interface InsightEntry {
  readonly item: Item;
  readonly recurrenceId?: string;
}

export interface InsightInput {
  /** Occurrences from about 30 days ago to the end of the look-ahead. */
  readonly entries: readonly InsightEntry[];
  readonly trackers: readonly { readonly tracker: Item; readonly linked: readonly Item[] }[];
  readonly now: Instant;
  readonly zone: IanaZone;
  readonly lookAheadDays?: number;
  readonly workingHours?: { readonly start: string; readonly end: string };
  readonly disabled?: readonly InsightKind[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Ctx extends InsightInput {
  readonly nowMs: number;
  readonly untilMs: number;
}

function startMs(item: Item, zone: IanaZone): number {
  const t = item.temporal;
  if (t.shape === 'moment') return instantToEpochMs(t.at);
  return instantToEpochMs(t.shape === 'interval' ? t.start : startOfDay(t.startDate, zone));
}

/** When it is over: a moment itself, an interval's end, or the end of the last day. */
function endMs(item: Item, zone: IanaZone): number {
  const t = item.temporal;
  if (t.shape === 'moment') return instantToEpochMs(t.at);
  return instantToEpochMs(t.shape === 'interval' ? t.end : startOfDay(t.endDate, zone));
}

const dayOf = (ms: number, zone: IanaZone): PlainDate => dateInZone(instantFromEpochMs(ms), zone);
const key = (e: InsightEntry): string => `${e.item.id}@${e.recurrenceId ?? ''}`;
const stamp = (items: readonly Item[]): string =>
  items.map((i) => `${i.id}:${String(i.revision)}`).join('|');
const quoted = (item: Item): string => `“${item.title}”`;
const upcoming = (ctx: Ctx, e: InsightEntry): boolean =>
  isPending(e.item.status) &&
  endMs(e.item, ctx.zone) >= ctx.nowMs &&
  startMs(e.item, ctx.zone) < ctx.untilMs;

function make(
  kind: InsightKind,
  idPart: string,
  items: readonly Item[],
  rest: Pick<Insight, 'severity' | 'title' | 'body'> & Partial<Pick<Insight, 'action'>>,
): Insight {
  return {
    id: `${kind}:${idPart}`,
    stamp: stamp(items),
    kind,
    itemIds: [...new Set(items.map((i) => i.id))],
    ...rest,
  };
}

function conflicts(ctx: Ctx): Insight[] {
  const timed = ctx.entries
    .filter(
      (e) =>
        upcoming(ctx, e) &&
        e.item.temporal.shape === 'interval' &&
        (e.item.availability === 'busy' || e.item.availability === 'unavailable'),
    )
    .sort((a, b) => startMs(a.item, ctx.zone) - startMs(b.item, ctx.zone));
  const out: Insight[] = [];
  for (const [i, a] of timed.entries()) {
    for (const b of timed.slice(i + 1)) {
      if (startMs(b.item, ctx.zone) >= endMs(a.item, ctx.zone)) break;
      const day = dayOf(startMs(b.item, ctx.zone), ctx.zone);
      out.push(
        make('conflict', `${key(a)}+${key(b)}`, [a.item, b.item], {
          severity: 'high',
          title: 'Two things at the same time',
          body: `${quoted(a.item)} and ${quoted(b.item)} overlap on ${day}.`,
          action: { kind: 'open_day', date: day, label: 'Open that day' },
        }),
      );
      if (out.length >= 10) return out;
    }
  }
  return out;
}

function overdue(ctx: Ctx): Insight[] {
  return ctx.entries
    .filter(
      (e) =>
        (e.item.semanticType === 'task' || e.item.semanticType === 'deadline') &&
        isPending(e.item.status) &&
        endMs(e.item, ctx.zone) < ctx.nowMs,
    )
    .sort((a, b) => endMs(b.item, ctx.zone) - endMs(a.item, ctx.zone))
    .slice(0, 10)
    .map((e) =>
      make('overdue', key(e), [e.item], {
        severity: e.item.priority >= 3 ? 'high' : 'medium',
        title: `Overdue: ${e.item.title}`,
        body: `It was due on ${dayOf(endMs(e.item, ctx.zone) - 1, ctx.zone)} and is not marked done.`,
        action: {
          kind: 'complete',
          itemId: e.item.id,
          ...(e.recurrenceId === undefined ? {} : { recurrenceId: e.recurrenceId }),
          label: 'Mark done',
        },
      }),
    );
}

function deadlineCluster(ctx: Ctx): Insight[] {
  const due = ctx.entries
    .filter((e) => e.item.semanticType === 'deadline' && e.item.priority >= 2 && upcoming(ctx, e))
    .sort((a, b) => endMs(a.item, ctx.zone) - endMs(b.item, ctx.zone));
  const out: Insight[] = [];
  for (let i = 0; i < due.length; i++) {
    const first = due[i];
    if (first === undefined) break;
    const limit = endMs(first.item, ctx.zone) + 2 * DAY;
    const group = due.slice(i).filter((e) => endMs(e.item, ctx.zone) <= limit);
    if (group.length < 3) continue;
    const items = group.map((e) => e.item);
    out.push(
      make('deadline_cluster', key(first), items, {
        severity: 'high',
        title: `${String(group.length)} deadlines within two days`,
        body: items.map(quoted).join(', '),
        action: {
          kind: 'open_day',
          date: dayOf(endMs(first.item, ctx.zone) - 1, ctx.zone),
          label: 'Open that day',
        },
      }),
    );
    i += group.length - 1;
  }
  return out;
}

const PREP_WORDS = /\b(prep|prepare|study|revise|revision|practice|rehears)/i;
const NEEDS_PREP_TAGS = new Set(['exam', 'interview']);

function missingPrep(ctx: Ctx): Insight[] {
  const hours = ctx.workingHours ?? { start: '09:00', end: '18:00' };
  const busy = busyIntervals(
    ctx.entries.map((e) => e.item),
    { zone: ctx.zone },
  );
  const out: Insight[] = [];
  for (const e of ctx.entries) {
    const item = e.item;
    const important =
      (item.priority >= 3 && (item.semanticType === 'event' || item.semanticType === 'deadline')) ||
      item.tags.some((t) => NEEDS_PREP_TAGS.has(t.toLowerCase()));
    if (!important || !upcoming(ctx, e)) continue;
    const at = startMs(item, ctx.zone);
    const from = Math.max(ctx.nowMs, at - 2 * DAY);
    if (at - from < HOUR) continue;
    const prepared = ctx.entries.some((o) => {
      const s = startMs(o.item, ctx.zone);
      return (
        o.item.id !== item.id &&
        s >= at - 2 * DAY &&
        s < at &&
        (PREP_WORDS.test(o.item.title) || o.item.tags.some((t) => t.toLowerCase() === 'prep'))
      );
    });
    if (prepared) continue;
    // The latest free hour before it, so the preparation is fresh.
    const slot = findFreeSlots(
      busy,
      { start: instantFromEpochMs(from), end: instantFromEpochMs(at) },
      { minDurationMs: HOUR, workingHours: hours, zone: ctx.zone },
    ).at(-1);
    const action =
      slot === undefined
        ? undefined
        : {
            kind: 'create_prep' as const,
            title: `Prep: ${item.title}`.slice(0, 200),
            start: instantFromEpochMs(instantToEpochMs(slot.end) - HOUR),
            end: slot.end,
            label: 'Schedule 1 h of prep',
          };
    out.push(
      make('missing_prep', key(e), [item], {
        severity: 'medium',
        title: `No preparation time for ${item.title}`,
        body:
          action === undefined
            ? 'There is no free hour in working hours in the two days before it.'
            : `Nothing is set aside in the two days before it on ${dayOf(at, ctx.zone)}.`,
        ...(action === undefined ? {} : { action }),
      }),
    );
  }
  return out;
}

function overloadedDays(ctx: Ctx): Insight[] {
  const out: Insight[] = [];
  const days = ctx.lookAheadDays ?? 14;
  let day = dateInZone(ctx.now, ctx.zone);
  for (let i = 0; i < days; i++, day = addDays(day, 1)) {
    const from = instantToEpochMs(startOfDay(day, ctx.zone));
    const to = instantToEpochMs(startOfDay(addDays(day, 1), ctx.zone));
    const timed = ctx.entries.filter(
      (e) =>
        e.item.temporal.shape === 'interval' &&
        e.item.status !== 'cancelled' &&
        startMs(e.item, ctx.zone) < to &&
        endMs(e.item, ctx.zone) > from,
    );
    const busyMs = busyIntervals(
      timed.map((e) => e.item),
      { zone: ctx.zone },
    ).reduce(
      (sum, b) =>
        sum +
        Math.max(
          0,
          Math.min(to, instantToEpochMs(b.end)) - Math.max(from, instantToEpochMs(b.start)),
        ),
      0,
    );
    if (busyMs <= 10 * HOUR && timed.length <= 8) continue;
    out.push(
      make(
        'overloaded_day',
        day,
        timed.map((e) => e.item),
        {
          severity: 'medium',
          title: `A very full day: ${day}`,
          body: `${String(Math.round(busyMs / HOUR))} hours booked across ${String(timed.length)} items.`,
          action: { kind: 'open_day', date: day, label: 'Open that day' },
        },
      ),
    );
  }
  return out;
}

function staleTrackers(ctx: Ctx): Insight[] {
  const out: Insight[] = [];
  for (const { tracker, linked } of ctx.trackers) {
    if (!isPending(tracker.status)) continue;
    const { staleDays } = trackerProgress(tracker, linked, ctx.now);
    if (staleDays < 14) continue;
    out.push(
      make('stale_tracker', tracker.id, [tracker, ...linked], {
        severity: 'low',
        title: `No progress on ${tracker.title}`,
        body: `Nothing linked to it has changed for ${String(staleDays)} days.`,
      }),
    );
  }
  return out;
}

function habitDrop(ctx: Ctx): Insight[] {
  const series = new Map<string, InsightEntry[]>();
  for (const e of ctx.entries) {
    if (e.recurrenceId === undefined || e.item.semanticType !== 'task') continue;
    const at = endMs(e.item, ctx.zone);
    if (at >= ctx.nowMs || at < ctx.nowMs - 28 * DAY) continue;
    series.set(e.item.id, [...(series.get(e.item.id) ?? []), e]);
  }
  const rate = (list: readonly InsightEntry[]): number =>
    list.filter((e) => e.item.status === 'completed').length / Math.max(1, list.length);
  const out: Insight[] = [];
  for (const [id, list] of series) {
    const recent = list.filter((e) => endMs(e.item, ctx.zone) >= ctx.nowMs - 14 * DAY);
    const before = list.filter((e) => endMs(e.item, ctx.zone) < ctx.nowMs - 14 * DAY);
    const first = list[0];
    if (first === undefined || recent.length === 0 || before.length === 0) continue;
    if (rate(list) >= 0.5 || rate(recent) >= rate(before)) continue;
    out.push(
      make('habit_drop', id, [first.item], {
        severity: 'low',
        title: `Slipping: ${first.item.title}`,
        body: `Done ${String(Math.round(rate(list) * 100))}% of the time over four weeks, and less lately.`,
      }),
    );
  }
  return out;
}

const DETECTORS: Record<InsightKind, (ctx: Ctx) => Insight[]> = {
  conflict: conflicts,
  overdue,
  deadline_cluster: deadlineCluster,
  missing_prep: missingPrep,
  overloaded_day: overloadedDays,
  stale_tracker: staleTrackers,
  habit_drop: habitDrop,
};

const RANK = { high: 0, medium: 1, low: 2 } as const;

/** Every enabled detector, most serious first. */
export function findInsights(input: InsightInput): Insight[] {
  const nowMs = instantToEpochMs(input.now);
  const ctx: Ctx = { ...input, nowMs, untilMs: nowMs + (input.lookAheadDays ?? 14) * DAY };
  const off = new Set(input.disabled ?? []);
  return INSIGHT_KINDS.filter((k) => !off.has(k))
    .flatMap((k) => DETECTORS[k](ctx))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/** Today's `HH:mm` as an instant, for the daily briefing. */
export function todayAt(now: Instant, zone: IanaZone, time: string): Instant | undefined {
  const r = localToInstant(`${dateInZone(now, zone)}T${time}`, zone);
  return r.ok ? r.value.instant : undefined;
}
