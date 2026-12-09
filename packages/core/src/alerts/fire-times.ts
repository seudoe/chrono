/**
 * Fire-time computation (prompt 02 §7): turns items, exceptions, alerts and the policy into the
 * sorted list of moments something should be shown. Pure; the app decides what to do with
 * missed ones.
 */
import { err, ok, type Result } from '../result/result.js';
import type { Alert, RecurrenceException } from '../model/index.js';
import type { Item } from '../model/item.js';
import type { ItemId } from '../ids/ids.js';
import { expand, type ExpandError, type Occurrence } from '../recurrence/index.js';
import { limits } from '../model/limits.js';
import { addDuration, negateDuration, parseDuration, type Duration } from '../time/duration.js';
import type { Clock } from '../time/clock.js';
import {
  addDays,
  compareInstants,
  instantToEpochMs,
  localToInstant,
  maxInstant,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '../time/time.js';
import type { Window } from '../time/window.js';
import type { AlertPolicy } from './policy.js';

export interface FireTime {
  readonly fireAt: Instant;
  readonly itemId: ItemId;
  readonly recurrenceId?: Instant | PlainDate;
  /** The alert id, or `policy:p<priority>:<rule>` / `policy:reminder`. */
  readonly origin: string;
  readonly persistent: boolean;
  readonly channels: readonly ('desktop' | 'mobile')[];
  /** Stable across devices: the same alert is never shown twice after sync. */
  readonly dedupeKey: string;
  readonly source: 'user' | 'policy' | 'extension';
}

export interface FireTimeInput {
  readonly items: readonly Item[];
  readonly exceptions: readonly RecurrenceException[];
  readonly alerts: readonly Alert[];
  readonly policy: AlertPolicy;
  readonly window: Window;
  readonly clock: Clock;
}

/** 53-bit string hash (cyrb53), hex. Stable everywhere; not cryptographic. */
function hash(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** `hash(itemId, recurrenceId, fireAt rounded to the minute)`. */
export function dedupeKey(
  itemId: ItemId,
  recurrenceId: Instant | PlainDate | undefined,
  fireAt: Instant,
): string {
  const minute = Math.floor(instantToEpochMs(fireAt) / 60_000);
  return hash(`${itemId}|${recurrenceId ?? ''}|${String(minute)}`);
}

interface Candidate {
  fireAt: Instant;
  itemId: ItemId;
  recurrenceId: Instant | PlainDate | undefined;
  origin: string;
  persistent: boolean;
  channels: readonly ('desktop' | 'mobile')[];
  source: 'user' | 'policy' | 'extension';
}

const PAD = (s: string): Duration => {
  const r = parseDuration(s);
  if (!r.ok) throw new Error(s);
  return r.value;
};

function timeOfDay(time: string): string {
  return /^\d{2}:\d{2}$/.test(time) ? time : '09:00';
}

function anchors(item: Item): { start?: Instant; end?: Instant; date?: PlainDate } {
  const t = item.temporal;
  if (t.shape === 'moment') return { start: t.at, end: t.at };
  if (t.shape === 'interval') return { start: t.start, end: t.end };
  return { date: t.startDate };
}

/** Largest shift (before and after) any alert for `item` can have; pads the expansion window. */
function offsetsFor(item: Item, alerts: readonly Alert[], policy: AlertPolicy): Duration[] {
  const out: Duration[] = [];
  for (const a of alerts) if (a.trigger.type === 'relative') out.push(a.trigger.offset);
  const rules = policy.byPriority[item.priority];
  if (rules !== undefined) {
    for (const e of rules.timed) out.push(e.offset);
    for (const e of rules.allDay) out.push(PAD(`-P${String(e.daysBefore + 1)}D`));
  }
  out.push(PAD('-P1D'), PAD('P1D'));
  return out;
}

/**
 * Computes every alert that fires inside `window` and not before `clock.now()`.
 *
 * Completed and cancelled occurrences produce nothing; cancelled exceptions are skipped;
 * relative alerts follow their (possibly overridden) occurrence; absolute alerts fire once.
 * Alerts for the same occurrence within `limits.alertMergeWindowMs` collapse into one (a user
 * alert beats a policy alert).
 */
export function computeFireTimes(input: FireTimeInput): Result<FireTime[], ExpandError> {
  const { items, exceptions, alerts, policy, window, clock } = input;
  const zone: IanaZone = clock.zone();
  const lowest = maxInstant(window.start, clock.now());
  const inRange = (t: Instant): boolean =>
    compareInstants(t, lowest) >= 0 && compareInstants(t, window.end) < 0;

  const alertsByItem = new Map<ItemId, Alert[]>();
  for (const a of alerts) {
    if (!a.enabled) continue;
    const list = alertsByItem.get(a.itemId);
    if (list === undefined) alertsByItem.set(a.itemId, [a]);
    else list.push(a);
  }
  const exByItem = new Map<ItemId, RecurrenceException[]>();
  for (const e of exceptions) {
    const list = exByItem.get(e.seriesId);
    if (list === undefined) exByItem.set(e.seriesId, [e]);
    else list.push(e);
  }

  const cands: Candidate[] = [];
  const push = (c: Candidate): void => {
    if (inRange(c.fireAt)) cands.push(c);
  };

  for (const item of items) {
    if (item.deletedAt !== undefined || item.semanticType === 'log') continue;
    const itemAlerts = alertsByItem.get(item.id) ?? [];

    // Absolute alerts fire once, at their instant, while the item is still pending.
    if (item.status !== 'completed' && item.status !== 'cancelled') {
      for (const a of itemAlerts) {
        if (a.trigger.type === 'absolute') {
          push({
            fireAt: a.trigger.at,
            itemId: item.id,
            recurrenceId: undefined,
            origin: a.id,
            persistent: a.persistent,
            channels: a.channels,
            source: a.source,
          });
        }
      }
    }

    // Pad the expansion window by the largest offsets so alerts shifted into the window count.
    const offs = offsetsFor(item, itemAlerts, policy);
    let from = window.start;
    let to = window.end;
    for (const o of offs) {
      const back = addDuration(window.start, negateDuration(o), zone);
      const fwd = addDuration(window.end, negateDuration(o), zone);
      if (compareInstants(back, from) < 0) from = back;
      if (compareInstants(fwd, to) > 0) to = fwd;
    }
    const expanded = expand(
      item,
      exByItem.get(item.id) ?? [],
      { start: from, end: to },
      {
        viewerZone: zone,
      },
    );
    if (!expanded.ok) return err(expanded.error);

    for (const occ of expanded.value.occurrences) {
      collectOccurrence(occ, item, itemAlerts, policy, zone, push);
    }
  }

  return ok(mergeCandidates(cands));
}

function collectOccurrence(
  occ: Occurrence,
  series: Item,
  itemAlerts: readonly Alert[],
  policy: AlertPolicy,
  zone: IanaZone,
  push: (c: Candidate) => void,
): void {
  const it = occ.item;
  if (it.status === 'completed' || it.status === 'cancelled') return;
  const recurrenceId = series.recurrence === undefined ? undefined : occ.recurrenceId;
  const a = anchors(it);
  const base = { itemId: series.id, recurrenceId } as const;

  // Reminder items fire at their own time.
  if (it.semanticType === 'reminder' && a.start !== undefined) {
    push({
      ...base,
      fireAt: a.start,
      origin: 'policy:reminder',
      persistent: false,
      channels: ['desktop'],
      source: 'policy',
    });
  }

  for (const al of itemAlerts) {
    if (al.trigger.type !== 'relative') continue;
    const anchor = al.trigger.anchor === 'start' ? a.start : a.end;
    if (anchor !== undefined) {
      push({
        ...base,
        fireAt: addDuration(anchor, al.trigger.offset, zone),
        origin: al.id,
        persistent: al.persistent,
        channels: al.channels,
        source: al.source,
      });
    } else if (a.date !== undefined) {
      const at = allDayInstant(addDays(a.date, 0), policy, zone);
      if (at !== undefined) {
        push({
          ...base,
          fireAt: addDuration(at, al.trigger.offset, zone),
          origin: al.id,
          persistent: al.persistent,
          channels: al.channels,
          source: al.source,
        });
      }
    }
  }

  const rules = policy.byPriority[it.priority];
  if (rules === undefined) return;
  // Deadlines anchor on the end (or the moment); everything else on the start.
  const timedAnchor = it.semanticType === 'deadline' ? a.end : a.start;
  if (timedAnchor !== undefined) {
    for (const e of rules.timed) {
      push({
        ...base,
        fireAt: addDuration(timedAnchor, e.offset, zone),
        origin: `policy:p${String(it.priority)}:${e.offset}`,
        persistent: e.persistent === true,
        channels: ['desktop'],
        source: 'policy',
      });
    }
  } else if (a.date !== undefined) {
    for (const e of rules.allDay) {
      const at = allDayInstant(addDays(a.date, -e.daysBefore), policy, zone);
      if (at !== undefined) {
        push({
          ...base,
          fireAt: at,
          origin: `policy:p${String(it.priority)}:allday-${String(e.daysBefore)}`,
          persistent: e.persistent === true,
          channels: ['desktop'],
          source: 'policy',
        });
      }
    }
  }
}

function allDayInstant(date: PlainDate, policy: AlertPolicy, zone: IanaZone): Instant | undefined {
  const r = localToInstant(`${date}T${timeOfDay(policy.allDayTime)}`, zone);
  return r.ok ? r.value.instant : undefined;
}

function rank(c: Candidate): number {
  return c.source === 'user' ? 0 : c.source === 'extension' ? 1 : 2;
}

/** Collapses alerts for one occurrence that fall within the merge window; sorts the result. */
function mergeCandidates(cands: Candidate[]): FireTime[] {
  const groups = new Map<string, Candidate[]>();
  for (const c of cands) {
    const k = `${c.itemId}|${c.recurrenceId ?? ''}`;
    const g = groups.get(k);
    if (g === undefined) groups.set(k, [c]);
    else g.push(c);
  }
  const out: FireTime[] = [];
  for (const group of groups.values()) {
    group.sort((x, y) => compareInstants(x.fireAt, y.fireAt));
    let cluster: Candidate[] = [];
    const flush = (): void => {
      if (cluster.length === 0) return;
      const keep = cluster.reduce((best, c) => (rank(c) < rank(best) ? c : best));
      const persistent = cluster.some((c) => c.persistent);
      out.push({
        fireAt: keep.fireAt,
        itemId: keep.itemId,
        ...(keep.recurrenceId === undefined ? {} : { recurrenceId: keep.recurrenceId }),
        origin: keep.origin,
        persistent,
        channels: [...new Set(cluster.flatMap((c) => c.channels))],
        dedupeKey: dedupeKey(keep.itemId, keep.recurrenceId, keep.fireAt),
        source: keep.source,
      });
      cluster = [];
    };
    for (const c of group) {
      const first = cluster[0];
      if (
        first !== undefined &&
        instantToEpochMs(c.fireAt) - instantToEpochMs(first.fireAt) > limits.alertMergeWindowMs
      ) {
        flush();
      }
      cluster.push(c);
    }
    flush();
  }
  out.sort(
    (x, y) =>
      compareInstants(x.fireAt, y.fireAt) ||
      (x.itemId < y.itemId ? -1 : x.itemId > y.itemId ? 1 : 0) ||
      (x.origin < y.origin ? -1 : x.origin > y.origin ? 1 : 0),
  );
  return out;
}
