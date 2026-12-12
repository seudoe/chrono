/** What the person does to the layout, as pure functions (prompt 15 §5, §6). */
import {
  containersOf,
  find,
  findContainer,
  type Layout,
  moveContainer,
  moveView,
  type Place,
} from './model.js';

/** The settings page owns a spot in the sidebar that is not part of the layout. */
export const SETTINGS = 'settings';

/** Which container each place shows now (`null`: none). */
export interface Open {
  readonly sidebar: string | null;
  readonly panel: string | null;
}

export type DropTarget = { readonly container: string } | { readonly index: number };
export interface Dragged {
  readonly kind: 'view' | 'container';
  readonly id: string;
}

/** A view or a whole container dropped into a container (join) or at a spot in a place. */
export function applyDrop(
  layout: Layout,
  dragged: Dragged,
  place: Place,
  target: DropTarget,
): Layout {
  if (dragged.kind === 'view') {
    return 'container' in target
      ? moveView(layout, dragged.id, { container: target.container })
      : moveView(layout, dragged.id, { place, index: target.index });
  }
  if ('index' in target) return moveContainer(layout, dragged.id, place, target.index);
  return joinContainers(layout, dragged.id, target.container);
}

/** Every view of one container goes to the end of another, keeping its order. */
function joinContainers(layout: Layout, from: string, into: string): Layout {
  const source = findContainer(layout, from);
  if (source === undefined || from === into || findContainer(layout, into) === undefined) {
    return layout;
  }
  return source.container.views.reduce(
    (next, view) => moveView(next, view, { container: into }),
    layout,
  );
}

/** A view dropped on another view's header lands before it, in that view's container. */
export function dropBefore(layout: Layout, viewId: string, before: string): Layout {
  const at = find(layout, before);
  if (at === undefined || viewId === before) return layout;
  return moveView(layout, viewId, { container: at.container.id, index: at.index });
}

/** One step along the place: the keyboard path of dragging an icon or a tab. */
export function nudgeContainer(layout: Layout, containerId: string, by: -1 | 1): Layout {
  const at = findContainer(layout, containerId);
  if (at === undefined) return layout;
  const to = at.index + by;
  if (to < 0 || to >= layout[at.place].length) return layout;
  return moveContainer(layout, containerId, at.place, by === 1 ? to + 1 : to);
}

/** Keeps `open` pointing at containers that exist; an empty place shows nothing. */
export function settle(layout: Layout, open: Open): Open {
  const pick = (place: Place): string | null => {
    const current = open[place];
    if (place === 'sidebar' && current === SETTINGS) return current;
    const list = containersOf(layout, place);
    if (current !== null && list.some((c) => c.id === current)) return current;
    return list[0]?.id ?? null;
  };
  const next = { sidebar: pick('sidebar'), panel: pick('panel') };
  return next.sidebar === open.sidebar && next.panel === open.panel ? open : next;
}

/** Makes the container that holds a view the open one of its place. */
export function reveal(
  layout: Layout,
  open: Open,
  viewId: string,
): { readonly open: Open; readonly place: Place } | undefined {
  const at = find(layout, viewId);
  if (at === undefined) return undefined;
  return { open: { ...open, [at.place]: at.container.id }, place: at.place };
}

/** The entries of a view's "Move to…" menu, and what each does. */
export interface MoveChoice {
  readonly id: string;
  readonly kind: 'side' | 'panel' | 'join';
  readonly container?: string;
}

export function moveChoices(layout: Layout, viewId: string): readonly MoveChoice[] {
  const here = find(layout, viewId);
  const joins = (['sidebar', 'panel'] as const).flatMap((place) =>
    containersOf(layout, place)
      .filter((c) => c.id !== here?.container.id)
      .map((c): MoveChoice => ({ id: `join:${c.id}`, kind: 'join', container: c.id })),
  );
  return [{ id: 'side', kind: 'side' }, { id: 'panel', kind: 'panel' }, ...joins];
}

export function applyChoice(layout: Layout, viewId: string, choice: MoveChoice): Layout {
  if (choice.kind === 'join' && choice.container !== undefined) {
    return moveView(layout, viewId, { container: choice.container });
  }
  return moveView(layout, viewId, { place: choice.kind === 'side' ? 'sidebar' : 'panel' });
}
