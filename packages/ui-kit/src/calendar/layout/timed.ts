import type { IanaZone, PlainDate } from '@kalends/core';
import type { CalendarEntry } from '../model.js';
import { dayFrame } from './day.js';

/** One entry's piece within one day column of a time grid. */
export interface TimedSegment {
  readonly entry: CalendarEntry;
  /** Minutes past local midnight (wall clock), 0–1440. */
  readonly startMinute: number;
  readonly endMinute: number;
  /** Column within its overlap cluster and how many columns it spans after expanding. */
  readonly column: number;
  readonly span: number;
  /** Columns in the cluster (width unit = 1 / columns). */
  readonly columns: number;
  /** The entry started on an earlier day / continues on a later one (continuation markers). */
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
}

/** Entries that didn't fit at a readable width: drawn as one "+N more" chip. */
export interface TimedOverflow {
  readonly entries: readonly CalendarEntry[];
  readonly startMinute: number;
  readonly endMinute: number;
  readonly column: number;
  readonly columns: number;
}

export interface TimedLayout {
  readonly segments: readonly TimedSegment[];
  readonly overflow: readonly TimedOverflow[];
}

export interface TimedLayoutOptions {
  /**
   * Most columns at a readable width (the view derives it from its width and the minimum block
   * width). Wider clusters keep `maxColumns − 1` columns and fold the rest into "+N more".
   */
  readonly maxColumns?: number | undefined;
  /** Short items (and moments) take at least this many minutes for packing and drawing. */
  readonly minMinutes?: number | undefined;
}

interface Piece {
  readonly entry: CalendarEntry;
  readonly start: number;
  readonly end: number;
  readonly drawEnd: number;
  readonly before: boolean;
  readonly after: boolean;
  column: number;
}

/**
 * Lay out the timed entries of one day column (prompt 03 §5.1), Google-Calendar style:
 * 1. Entries are cut to the day (midnight-spanning ones become per-day segments with
 *    continuation markers) and positioned by wall-clock minutes in `zone`.
 * 2. Transitively overlapping entries form a cluster; each takes the first free column
 *    (earlier starts first, longer first on ties).
 * 3. Each segment then expands right across columns that are free for its whole time span.
 * 4. Clusters wider than `maxColumns` fold their extra columns into one overflow chip.
 * Pure; O(n log n + n·c) for c columns.
 */
export function layoutTimedEvents(
  entries: readonly CalendarEntry[],
  day: PlainDate,
  zone: IanaZone,
  options: TimedLayoutOptions = {},
): TimedLayout {
  const maxColumns = Math.max(2, options.maxColumns ?? 4);
  const minMinutes = options.minMinutes ?? 20;
  const frame = dayFrame(day, zone);

  const pieces: Piece[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'timed') continue;
    const isMoment = entry.endMs <= entry.startMs;
    // A moment belongs to the day it falls in; an interval to the days it overlaps.
    const inDay = isMoment
      ? entry.startMs >= frame.startMs && entry.startMs < frame.endMs
      : entry.startMs < frame.endMs && entry.endMs > frame.startMs;
    if (!inDay) continue;
    const start = frame.wallMinute(entry.startMs);
    const end = isMoment ? start : frame.wallMinute(entry.endMs);
    const drawEnd = Math.min(1440, Math.max(end, start + minMinutes));
    // Pin very late short items so they stay inside the day.
    const pinnedStart = drawEnd - start < minMinutes ? Math.max(0, drawEnd - minMinutes) : start;
    pieces.push({
      entry,
      start: pinnedStart,
      end,
      drawEnd,
      before: entry.startMs < frame.startMs,
      after: entry.endMs > frame.endMs,
      column: 0,
    });
  }
  pieces.sort((a, b) => a.start - b.start || b.drawEnd - a.drawEnd || cmp(a.entry.id, b.entry.id));

  const segments: TimedSegment[] = [];
  const overflow: TimedOverflow[] = [];
  let cluster: Piece[] = [];
  let clusterEnd = -1;
  const flush = (): void => {
    if (cluster.length > 0) placeCluster(cluster, maxColumns, segments, overflow);
    cluster = [];
    clusterEnd = -1;
  };
  for (const piece of pieces) {
    if (piece.start >= clusterEnd) flush();
    cluster.push(piece);
    clusterEnd = Math.max(clusterEnd, piece.drawEnd);
  }
  flush();
  return { segments, overflow };
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function placeCluster(
  cluster: Piece[],
  maxColumns: number,
  segments: TimedSegment[],
  overflow: TimedOverflow[],
): void {
  // Greedy columns: the first column whose last piece has ended.
  const columnEnds: number[] = [];
  const byColumn: Piece[][] = [];
  for (const piece of cluster) {
    let c = columnEnds.findIndex((end) => end <= piece.start);
    if (c === -1) {
      c = columnEnds.length;
      columnEnds.push(0);
      byColumn.push([]);
    }
    piece.column = c;
    columnEnds[c] = piece.drawEnd;
    byColumn[c]?.push(piece);
  }

  const total = columnEnds.length;
  const folded = total > maxColumns;
  const columns = folded ? maxColumns : total;
  const visibleColumns = folded ? maxColumns - 1 : total;

  const overlapsColumn = (piece: Piece, column: number): boolean =>
    (byColumn[column] ?? []).some((o) => o.start < piece.drawEnd && o.drawEnd > piece.start);

  const hidden: Piece[] = [];
  for (const piece of cluster) {
    if (piece.column >= visibleColumns) {
      hidden.push(piece);
      continue;
    }
    // Expand right while the next column is free for the whole span (and still visible).
    let span = 1;
    while (piece.column + span < visibleColumns && !overlapsColumn(piece, piece.column + span)) {
      span += 1;
    }
    // A piece next to the overflow column never covers it.
    segments.push({
      entry: piece.entry,
      startMinute: piece.start,
      endMinute: piece.drawEnd,
      column: piece.column,
      span,
      columns,
      continuesBefore: piece.before,
      continuesAfter: piece.after,
    });
  }
  if (hidden.length > 0) {
    overflow.push({
      entries: hidden.map((p) => p.entry),
      startMinute: Math.min(...hidden.map((p) => p.start)),
      endMinute: Math.max(...hidden.map((p) => p.drawEnd)),
      column: maxColumns - 1,
      columns,
    });
  }
}
