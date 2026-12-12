/** Moving between pages and rearranging tabs: what the shell’s gestures call (prompt 15). */
import { type Layout, type Place, findContainer } from '../layout/model.js';
import {
  applyChoice,
  applyDrop,
  dropBefore,
  moveChoices,
  nudgeContainer,
  type Dragged,
  type DropTarget,
  type MoveChoice,
} from '../layout/workbench.js';
import { SETTINGS } from '../layout/workbench.js';
import { layoutPatch, revealPatch, useUi, type MainPage } from './store.js';

const state = (): ReturnType<typeof useUi.getState> => useUi.getState();

/** Opens a page in the main view; the way back to the previous one is forgotten. */
export function openPage(page: MainPage): void {
  state().set({ page, returnPage: null });
}

/** `< Calendar`: back to the calendar, remembering where it came from. */
export function goCalendar(): void {
  const { page } = state();
  state().set({ page: 'calendar', returnPage: page === 'calendar' ? state().returnPage : page });
}

/** The button on the calendar that returns to the page `< Calendar` left. */
export function goBackToPage(): void {
  const { returnPage } = state();
  if (returnPage !== null) state().set({ page: returnPage, returnPage: null });
}

/** The settings page, and the settings list in the sidebar. */
export function openSettings(): void {
  const s = state();
  s.set({
    page: 'settings',
    returnPage: null,
    open: { ...s.open, sidebar: SETTINGS },
    sidebar: { ...s.sidebar, collapsed: false },
  });
}

/** Shows a tab: opens its container and its place. */
export function revealView(viewId: string): void {
  state().set(revealPatch(state(), viewId));
}

function change(next: Layout, show?: string): void {
  const s = state();
  if (next === s.layout) return;
  const patch = layoutPatch(s, next);
  s.set(patch);
  if (show !== undefined) s.set(revealPatch({ ...s, ...patch }, show));
}

export function dropOn(dragged: Dragged, place: Place, target: DropTarget): void {
  const s = state();
  const next = applyDrop(s.layout, dragged, place, target);
  // A dropped view opens to where it landed, and so do the views of a tab joined to another.
  const joined =
    dragged.kind === 'container' && 'container' in target
      ? findContainer(s.layout, dragged.id)?.container.views[0]
      : undefined;
  change(next, dragged.kind === 'view' ? dragged.id : joined);
  if (dragged.kind === 'container') {
    const after = state();
    const lands = next[place].some((c) => c.id === dragged.id);
    if (lands) after.set({ open: { ...after.open, [place]: dragged.id } });
  }
}

export function dropBeforeView(dragged: Dragged, before: string): void {
  if (dragged.kind !== 'view') return;
  change(dropBefore(state().layout, dragged.id, before), dragged.id);
}

export function moveContainerBy(containerId: string, by: -1 | 1): void {
  change(nudgeContainer(state().layout, containerId, by));
}

export function moveContainerToPlace(containerId: string, place: Place): void {
  const dragged = { kind: 'container', id: containerId } as const;
  dropOn(dragged, place, { index: state().layout[place].length });
}

export function choicesFor(viewId: string): readonly MoveChoice[] {
  return moveChoices(state().layout, viewId);
}

export function chooseMove(viewId: string, choice: MoveChoice): void {
  change(applyChoice(state().layout, viewId, choice), viewId);
}

/** The panel’s X, the status bar button and Ctrl+J. */
export function togglePanel(): void {
  const { panel, layout } = state();
  if (layout.panel.length === 0 && panel.collapsed) return;
  state().set({ panel: { ...panel, collapsed: !panel.collapsed } });
}

export function toggleSidebar(): void {
  const { sidebar } = state();
  state().set({ sidebar: { ...sidebar, collapsed: !sidebar.collapsed } });
}
