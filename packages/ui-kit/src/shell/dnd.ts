import { type DragEvent, useState, useSyncExternalStore } from 'react';

/** What is being dragged: one view (tab) or a whole container (an activity icon or panel tab). */
export interface Dragged {
  readonly kind: 'view' | 'container';
  readonly id: string;
}

const DRAG_TYPE = 'application/x-chrono-layout';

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

export interface DropTarget {
  readonly props: {
    readonly onDragOver: (e: DragEvent) => void;
    readonly onDragLeave: (e: DragEvent) => void;
    readonly onDrop: (e: DragEvent) => void;
  };
  /** A drag that would be accepted is over the element. */
  readonly over: boolean;
}

/** Makes an element accept a dragged view or container; `accepts` filters what counts. */
export function useDropTarget(
  onDrop: (dragged: Dragged) => void,
  accepts: (dragged: Dragged) => boolean = () => true,
): DropTarget {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e) => {
        if (current === null || !accepts(current)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e) => {
        setOver(false);
        const dragged = current;
        if (dragged === null || !accepts(dragged)) return;
        e.preventDefault();
        e.stopPropagation();
        publish(null);
        onDrop(dragged);
      },
    },
  };
}
