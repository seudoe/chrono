import {
  type IanaZone,
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  type PlainDate,
  toZoned,
} from '@synqroy/core';
import { plusDays } from './dates.js';
import type { LaneBar } from './layout/all-day.js';
import type { TimedOverflow, TimedSegment } from './layout/timed.js';

/*
 * Keyboard model of the time grid (prompt 03 §5.2). Every focusable thing has a key:
 *   a:<day>          the all-day cell of a day column
 *   b:<entry id>     an all-day bar (lives in its first visible day)
 *   s:<day>:<hour>   an hour slot
 *   e:<entry id>@<day>  a timed segment
 *   o:<day>:<minute> a "+N more" chip
 * Each day column is one sequence, top to bottom: the all-day cell, its bars, then every hour
 * slot followed by the items starting in that hour. ↑/↓ walk the sequence, ←/→ jump to the
 * same hour in the next day, Home/End go to the first/last slot.
 */

export interface GridDay {
  readonly segments: readonly TimedSegment[];
  readonly overflow: readonly TimedOverflow[];
}

export interface FocusModel {
  readonly sequences: readonly (readonly string[])[];
  /** Hour row of each key (-1 for the all-day row), and its day. */
  readonly position: ReadonlyMap<string, { readonly day: number; readonly hour: number }>;
}

export const slotKey = (day: number, hour: number): string => `s:${String(day)}:${String(hour)}`;
export const segmentKey = (id: string, day: number): string => `e:${id}@${String(day)}`;

export function buildFocusModel(days: readonly GridDay[], bars: readonly LaneBar[]): FocusModel {
  const position = new Map<string, { day: number; hour: number }>();
  const sequences = days.map((day, d) => {
    const allDay = `a:${String(d)}`;
    const seq: string[] = [allDay];
    position.set(allDay, { day: d, hour: -1 });
    for (const bar of bars) {
      if (bar.startColumn !== d) continue;
      const key = `b:${bar.entry.id}`;
      seq.push(key);
      position.set(key, { day: d, hour: -1 });
    }
    const byHour: { key: string; minute: number; column: number }[][] = Array.from(
      { length: 24 },
      () => [],
    );
    for (const s of day.segments) {
      const hour = Math.min(23, Math.floor(s.startMinute / 60));
      byHour[hour]?.push({
        key: segmentKey(s.entry.id, d),
        minute: s.startMinute,
        column: s.column,
      });
    }
    for (const o of day.overflow) {
      const hour = Math.min(23, Math.floor(o.startMinute / 60));
      byHour[hour]?.push({
        key: `o:${String(d)}:${String(o.startMinute)}`,
        minute: o.startMinute,
        column: o.column,
      });
    }
    for (let h = 0; h < 24; h += 1) {
      const key = slotKey(d, h);
      seq.push(key);
      position.set(key, { day: d, hour: h });
      const items = byHour[h] ?? [];
      items.sort((a, b) => a.minute - b.minute || a.column - b.column);
      for (const item of items) {
        seq.push(item.key);
        position.set(item.key, { day: d, hour: h });
      }
    }
    return seq;
  });
  return { sequences, position };
}

/** The key focus moves to for a navigation key, or `undefined` when the key isn't handled. */
export function nextFocus(
  model: FocusModel,
  current: string,
  key: string,
  ctrl: boolean,
): string | undefined {
  const pos = model.position.get(current);
  if (!pos) return undefined;
  const seq = model.sequences[pos.day] ?? [];
  const index = seq.indexOf(current);
  const lastDay = model.sequences.length - 1;
  const sameRow = (day: number): string =>
    pos.hour < 0 ? `a:${String(day)}` : slotKey(day, pos.hour);
  switch (key) {
    case 'ArrowDown':
      return seq[Math.min(seq.length - 1, index + 1)];
    case 'ArrowUp':
      return seq[Math.max(0, index - 1)];
    case 'ArrowRight':
      return sameRow(Math.min(lastDay, pos.day + 1));
    case 'ArrowLeft':
      return sameRow(Math.max(0, pos.day - 1));
    case 'Home':
      return ctrl ? slotKey(0, 0) : slotKey(pos.day, 0);
    case 'End':
      return ctrl ? slotKey(lastDay, 23) : slotKey(pos.day, 23);
    case 'PageUp':
      return pos.hour < 0 ? current : slotKey(pos.day, Math.max(0, pos.hour - 6));
    case 'PageDown':
      return slotKey(pos.day, Math.min(23, Math.max(0, pos.hour) + 6));
    default:
      return undefined;
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The instant of a wall-clock minute (0–1440) on `date` in `zone` (DST gaps move forward). */
export function wallToMs(date: PlainDate, minute: number, zone: IanaZone): number {
  const dayOffset = Math.floor(minute / 1440);
  const m = minute - dayOffset * 1440;
  const local = `${plusDays(date, dayOffset)}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const r = localToInstant(local, zone);
  if (!r.ok) throw new Error(`Invalid local time ${local}`);
  return instantToEpochMs(r.value.instant);
}

/** Shifts an instant by whole days keeping its wall-clock time in `zone` (Alt+←/→). */
export const shiftDays = (ms: number, days: number, zone: IanaZone): number =>
  toZoned(instantFromEpochMs(ms), zone).add({ days }).epochMilliseconds;

export const snapMinute = (minute: number, step: number): number =>
  Math.round(minute / step) * step;
