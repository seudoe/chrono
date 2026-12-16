import type { IanaZone, PlainDate } from '@kalends/core';
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { CalendarEntry } from './model.js';
import { snapMinute, wallToMs } from './time-grid.js';

/** What a drag in the time grid proposes. Read by the preview only, so the grid never re-renders. */
export interface DragPreview {
  readonly kind: 'create' | 'move' | 'resize';
  readonly entry?: CalendarEntry | undefined;
  readonly day: number;
  /** Wall minutes in `day` (may pass 1440 for moves into the next day: the preview clips). */
  readonly startMinute: number;
  readonly endMinute: number;
  readonly startMs: number;
  readonly endMs: number;
  /** Why the drop would be refused (read-only entry, `canDrop`). */
  readonly refused?: string | undefined;
}

interface PreviewState {
  readonly preview: DragPreview | null;
  /** Polite live-region text: proposed times while dragging, results of keyboard moves. */
  readonly announcement: string;
}

/** A tiny external store: the drag preview and the live region subscribe, nothing else. */
export class PreviewStore {
  private state: PreviewState = { preview: null, announcement: '' };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly get = (): PreviewState => this.state;

  set(patch: Partial<PreviewState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

export const usePreviewState = (store: PreviewStore): PreviewState =>
  useSyncExternalStore(store.subscribe, store.get, store.get);

export interface DragCallbacks {
  readonly dates: readonly PlainDate[];
  readonly zone: IanaZone;
  readonly snap: number;
  readonly defaultMinutes: number;
  readonly entryById: (id: string) => CalendarEntry | undefined;
  /** Wall start minute of an entry's segment in a day column (for the grab offset). */
  readonly segmentStart: (id: string, day: number) => number | undefined;
  readonly describe: (preview: DragPreview) => string;
  readonly refusal: (preview: DragPreview) => string | undefined;
  /** Announced when Esc cancels a drag. */
  readonly cancelled: string;
  readonly onCreate?: ((range: { startMs: number; endMs: number }) => void) | undefined;
  readonly onMove?:
    ((entry: CalendarEntry, range: { startMs: number; endMs: number }) => void) | undefined;
  readonly onResize?:
    ((entry: CalendarEntry, range: { startMs: number; endMs: number }) => void) | undefined;
  /** A drop that was refused because the entry is read-only. */
  readonly onReadOnlyAttempt?: ((entry: CalendarEntry) => void) | undefined;
}

const THRESHOLD_PX = 4;

function swallowClick(click: MouseEvent): void {
  click.stopPropagation();
  click.preventDefault();
}

/**
 * Pointer drags on the time-grid body (prompt 03 §5.1): on empty space → create a range (a
 * click creates `defaultMinutes` at the snapped time), on a block → move, on its bottom handle
 * → resize. Snaps to `snap` minutes, previews through the store, Esc cancels. A press that
 * never passes the threshold stays a click (opening the entry).
 */
export function useGridDrag(
  body: RefObject<HTMLElement | null>,
  store: PreviewStore,
  callbacks: DragCallbacks,
): (e: ReactPointerEvent<HTMLElement>) => void {
  const cb = useRef(callbacks);
  cb.current = callbacks;

  return (e) => {
    const el = body.current;
    if (!el || e.button !== 0 || !e.isPrimary) return;
    const target = e.target as Element;
    const entryEl = target.closest<HTMLElement>('[data-entry-id]');
    const isResize = target.closest('[data-resize]') !== null;
    const slotEl = target.closest<HTMLElement>('[data-slot]');
    const c = cb.current;
    const entry = entryEl ? c.entryById(entryEl.dataset.entryId ?? '') : undefined;
    if (!entry && !slotEl) return;
    if (!entry && !c.onCreate) return;
    if (entry && !(isResize ? c.onResize : c.onMove)) return;

    // Day columns from the first hour row (also correct right-to-left), body height for minutes.
    const columns = [...el.querySelectorAll<HTMLElement>('[data-hour="0"] [data-slot]')].map(
      (cell) => cell.getBoundingClientRect(),
    );
    const rect = el.getBoundingClientRect();
    const locate = (x: number, y: number): { day: number; minute: number } => {
      // The column under the pointer, or the nearest one when it is outside the days.
      let day = 0;
      let best = Number.POSITIVE_INFINITY;
      columns.forEach((r, i) => {
        const distance = x < r.left ? r.left - x : x >= r.right ? x - r.right + 1 : 0;
        if (distance < best) {
          best = distance;
          day = i;
        }
      });
      const minute = Math.min(1440, Math.max(0, ((y - rect.top) / rect.height) * 1440));
      return { day, minute };
    };

    const origin = locate(e.clientX, e.clientY);
    const startX = e.clientX;
    const startY = e.clientY;
    const originDay = Number(entryEl?.dataset.day ?? origin.day);
    const grabOffset = entry
      ? origin.minute - (c.segmentStart(entry.id, originDay) ?? origin.minute)
      : 0;
    const duration = entry ? entry.endMs - entry.startMs : 0;
    let started = false;
    let current: DragPreview | null = null;

    const compute = (x: number, y: number): DragPreview => {
      const { day, minute } = locate(x, y);
      const date = c.dates[day] ?? c.dates[0];
      if (!date) throw new Error('No days');
      if (!entry) {
        const a = Math.floor(origin.minute / c.snap) * c.snap;
        const b = snapMinute(minute, c.snap);
        const startMinute = Math.min(a, b);
        const endMinute = Math.max(startMinute + c.snap, Math.max(a, b));
        const originDate = c.dates[origin.day] ?? date;
        return {
          kind: 'create',
          day: origin.day,
          startMinute,
          endMinute,
          startMs: wallToMs(originDate, startMinute, c.zone),
          endMs: wallToMs(originDate, endMinute, c.zone),
        };
      }
      if (isResize) {
        const segStart = c.segmentStart(entry.id, originDay) ?? 0;
        const endMinute = Math.max(segStart + c.snap, snapMinute(minute, c.snap));
        const originDate = c.dates[originDay] ?? date;
        return {
          kind: 'resize',
          entry,
          day: originDay,
          startMinute: segStart,
          endMinute,
          startMs: entry.startMs,
          endMs: wallToMs(originDate, endMinute, c.zone),
        };
      }
      const startMinute = snapMinute(minute - grabOffset, c.snap);
      const startMs = wallToMs(date, Math.max(0, startMinute), c.zone);
      return {
        kind: 'move',
        entry,
        day,
        startMinute,
        endMinute: startMinute + duration / 60_000,
        startMs,
        endMs: startMs + duration,
      };
    };

    const update = (next: DragPreview): void => {
      const refused = c.refusal(next);
      const preview = refused === undefined ? next : { ...next, refused };
      const changed =
        current?.startMs !== preview.startMs ||
        current.endMs !== preview.endMs ||
        current.day !== preview.day;
      current = preview;
      store.set({ preview, ...(changed && { announcement: c.describe(preview) }) });
    };

    const finish = (commit: boolean): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      const done = current;
      store.set({ preview: null });
      if (!commit || !done) return;
      if (done.refused !== undefined) {
        if (done.entry?.isReadOnly) c.onReadOnlyAttempt?.(done.entry);
        return;
      }
      const range = { startMs: done.startMs, endMs: done.endMs };
      if (done.kind === 'create') c.onCreate?.(range);
      else if (done.entry && done.kind === 'move') c.onMove?.(done.entry, range);
      else if (done.entry) c.onResize?.(done.entry, range);
    };
    const onMove = (ev: PointerEvent): void => {
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < THRESHOLD_PX) return;
        started = true;
        // The click that may follow a drag must not open the entry or create another item.
        window.addEventListener('click', swallowClick, { capture: true, once: true });
      }
      update(compute(ev.clientX, ev.clientY));
    };
    const onUp = (): void => {
      if (!started && !entry) {
        // A plain click on an empty slot: create the default length at the snapped time.
        const startMinute = Math.floor(origin.minute / c.snap) * c.snap;
        const date = c.dates[origin.day];
        if (date) {
          const startMs = wallToMs(date, startMinute, c.zone);
          c.onCreate?.({ startMs, endMs: wallToMs(date, startMinute + c.defaultMinutes, c.zone) });
        }
      }
      finish(started);
      // A click follows pointerup in the same task, if at all (not when the block moved away
      // from under the pointer): drop the guard afterwards so it can't eat a later click.
      setTimeout(() => {
        window.removeEventListener('click', swallowClick, { capture: true });
      }, 0);
    };
    const onCancel = (): void => {
      finish(false);
    };
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      if (started) store.set({ announcement: c.cancelled });
      finish(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  };
}
