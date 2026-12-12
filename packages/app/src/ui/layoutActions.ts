/** Opening and closing the main view’s tabs, and rearranging the others: what the shell’s gestures call (prompt 15). */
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
import { closeTab, openTab, togglePin } from '../layout/tabs.js';
import { layoutPatch, revealPatch, useUi, type MainPage } from './store.js';

const state = (): ReturnType<typeof useUi.getState> => useUi.getState();

/** Shows a page of the main view, giving it a tab if it has none. */
export function openPage(page: MainPage): void {
  state().set({ page, tabs: openTab(state().tabs, page) });
}

export function goCalendar(): void {
  state().set({ page: 'calendar' });
}

export function openSettings(): void {
  openPage('settings');
}

export function closePage(page: MainPage): void {
  const { tabs, active } = closeTab(state().tabs, state().page, page);
  state().set({ tabs, page: active });
}

export function closeOtherPages(keep: MainPage): void {
  for (const { page } of state().tabs) if (page !== keep) closePage(page);
}

export function togglePagePin(page: MainPage): void {
  state().set({ tabs: togglePin(state().tabs, page) });
}

/** One step along the tabs, the calendar included, wrapping round. */
export function stepPage(by: -1 | 1): void {
  const pages: MainPage[] = ['calendar', ...state().tabs.map((t) => t.page)];
  const at = pages.indexOf(state().page);
  openPage(pages[(at + by + pages.length) % pages.length] ?? 'calendar');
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
