import { type DragEvent, useState, useSyncExternalStore } from 'react';

/** What is being dragged: one view (tab) or a whole container (an activity icon or panel tab). */
export interface Dragged {
  readonly kind: 'view' | 'container';
  readonly id: string;
}

const DRAG_TYPE = 'application/x-synqroy-layout';

// Browsers hide drag data during dragover, and a layout drag never leaves this window, so the
// thing being dragged lives here. setData is still needed for the drag to start everywhere.
let current: Dragged | null = null;
const listeners = new Set<() => void>();
const publish = (next: Dragged | null): void => {
  current = next;
  for (const l of listeners) l();
};

export function beginDrag(e: DragEvent, dragged: Dragged): void {
  e.dataTransfer.setData(DRAG_TYPE, `${dragged.kind}:${dragged.id}`);
  e.dataTransfer.effectAllowed = 'move';
  publish(dragged);
}

export function endDrag(): void {
  publish(null);
}

/** The drag in progress, if any: the shell shows its drop zones while one is. */
export function useDragged(): Dragged | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Where over an element the pointer is: its two edges mean "beside it", the middle "into it". */
export type DropZone = 'before' | 'join' | 'after';

const EDGE = 0.25;

export function zoneAt(e: DragEvent, axis: 'x' | 'y'): DropZone {
  const box = e.currentTarget.getBoundingClientRect();
  const at = axis === 'x' ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height;
  return at < EDGE ? 'before' : at > 1 - EDGE ? 'after' : 'join';
}

export interface DropTarget {
  readonly props: {
    readonly onDragOver: (e: DragEvent) => void;
    readonly onDragLeave: (e: DragEvent) => void;
    readonly onDrop: (e: DragEvent) => void;
  };
  /** A drag that would be accepted is over the element. */
  readonly over: boolean;
  /** The part of the element it is over, when the target tells them apart. */
  readonly zone: DropZone | undefined;
}

/** Makes an element accept a dragged view or container; `accepts` filters what counts. */
export function useDropTarget(
  onDrop: (dragged: Dragged, zone: DropZone) => void,
  accepts: (dragged: Dragged) => boolean = () => true,
  /** Given, a dragged container has zones along this axis; a view is always taken "into". */
  axis?: 'x' | 'y',
): DropTarget {
  const [zone, setZone] = useState<DropZone>();
  const where = (e: DragEvent): DropZone =>
    axis === undefined || current?.kind !== 'container' ? 'join' : zoneAt(e, axis);
  return {
    over: zone !== undefined,
    zone,
    props: {
      onDragOver: (e) => {
        if (current === null || !accepts(current)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setZone(where(e));
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setZone(undefined);
      },
      onDrop: (e) => {
        setZone(undefined);
        const dragged = current;
        if (dragged === null || !accepts(dragged)) return;
        e.preventDefault();
        e.stopPropagation();
        // Read before the drag is cleared: the zone depends on what is being dragged.
        const dropped = where(e);
        publish(null);
        onDrop(dragged, dropped);
      },
    },
  };
}
