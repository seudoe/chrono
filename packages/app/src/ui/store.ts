import { create } from 'zustand';
import type { CalendarView } from '@kalends/ui-kit';
import type { PlainDate } from '@kalends/core';
import type { Layout, Place } from '../layout/model.js';
import type { Loaded, Tab } from '../layout/tabs.js';
import { reveal, settle, type Open } from '../layout/workbench.js';

/** What the main view shows (prompt 15 §7). */
export type MainPage =
  | 'calendar'
  | 'settings'
  | 'trash'
  /** The install consent for a package that was picked or fetched. */
  | 'install'
  | `extension:${string}`
  /** A main-view page of an extension: `view:<extension id>:<view id>`. */
  | `view:${string}`;

/** The starting layout is built from the views the app knows; this is the empty one before that. */
export const NO_LAYOUT: Layout = { sidebar: [], panel: [] };

export interface Selection {
  readonly itemId: string | null;
  readonly seriesRecurrenceId?: string | undefined;
}

export interface UiState {
  // layout
  /** The main view. */
  page: MainPage;
  /** The tabs of the main view besides the calendar, pinned ones first. */
  tabs: readonly Tab<MainPage>[];
  /** The tabs whose content is loaded, with when each was last on screen. */
  loaded: Loaded;
  /** Which tabs are in which container, in order: the part that follows the person's account. */
  layout: Layout;
  /** The container each place shows now. */
  open: Open;
  sidebar: { size: number; collapsed: boolean };
  /** Collapsed means closed: the X hides the panel and its title bar. */
  panel: { size: number; collapsed: boolean };
  panelPosition: 'right' | 'bottom';
  /** Tabs whose section is folded up inside a container that shows several. */
  collapsedViews: ReadonlySet<string>;
  focusMode: boolean;
  // calendar
  view: CalendarView;
  date: PlainDate | null;
  nDays: number;
  // explorer
  checked: ReadonlySet<string> | null; // null until hydrated; then the set of visible directory ids
  expanded: ReadonlySet<string>;
  /** Heights the viewer dragged sidebar sections to (px), by section id. */
  sectionHeights: Readonly<Record<string, number>>;
  explorerSelection: ReadonlySet<string>;
  /** The directory that is selected, or holds the selected item: new things go there. */
  folder: string | null;
  // selection and editing
  selection: Selection;
  editing: boolean;
  /** A locked event someone just tried to change: the dialog about it is open. */
  lockedItem: string | null;
  creating: { draft: Record<string, unknown> } | null;
  // overlays
  paletteOpen: boolean;
  paletteMode: 'commands' | 'items';
  quickAddOpen: boolean;
  // search view
  searchText: string;
  searchView: 'search' | 'trash';
  centreOpen: boolean;
  captureTextOpen: boolean;
  hydrated: boolean;
}

export interface UiActions {
  set(patch: Partial<UiState>): void;
  select(itemId: string | null, seriesRecurrenceId?: string): void;
}

export const useUi = create<UiState & UiActions>((set) => ({
  page: 'calendar',
  tabs: [],
  loaded: {},
  layout: NO_LAYOUT,
  open: { sidebar: null, panel: null },
  sidebar: { size: 300, collapsed: false },
  panel: { size: 360, collapsed: true },
  panelPosition: 'right',
  collapsedViews: new Set(),
  focusMode: false,
  view: 'week',
  date: null,
  nDays: 4,
  checked: null,
  expanded: new Set(),
  sectionHeights: {},
  explorerSelection: new Set(),
  folder: null,
  selection: { itemId: null },
  editing: false,
  lockedItem: null,
  creating: null,
  paletteOpen: false,
  paletteMode: 'commands',
  quickAddOpen: false,
  searchText: '',
  searchView: 'search',
  centreOpen: false,
  captureTextOpen: false,
  hydrated: false,
  set: (patch) => {
    set(patch);
  },
  select: (itemId, seriesRecurrenceId) => {
    set((s) => ({
      selection: { itemId, seriesRecurrenceId },
      editing: false,
      creating: null,
      // Opening an item shows its details, wherever the person keeps that tab.
      ...(itemId === null ? {} : revealPatch(s, 'details')),
    }));
  },
}));

/**
 * What it takes to show a tab: its container becomes the open one of its place, the place opens
 * (the sidebar, or the panel with its title bar) and the tab's section unfolds.
 */
export function revealPatch(
  s: Pick<UiState, 'layout' | 'open' | 'sidebar' | 'panel' | 'collapsedViews'>,
  viewId: string,
): Partial<UiState> {
  const shown = reveal(s.layout, s.open, viewId);
  if (shown === undefined) return {};
  const place: Place = shown.place;
  const unfolded = new Set(s.collapsedViews);
  unfolded.delete(viewId);
  return {
    open: shown.open,
    collapsedViews: unfolded,
    ...(place === 'sidebar'
      ? { sidebar: { ...s.sidebar, collapsed: false } }
      : { panel: { ...s.panel, collapsed: false } }),
  };
}

/** A new layout, with `open` kept pointing at containers that exist. */
export function layoutPatch(
  s: Pick<UiState, 'open'>,
  layout: Layout,
): Pick<UiState, 'layout' | 'open'> {
  return { layout, open: settle(layout, s.open) };
}

/** The part of UI state that survives restarts (prompt 04 §3), stored through settings. */
export interface PersistedUi {
  /** The main view’s tabs and which was showing; they stay on this device. */
  page?: MainPage;
  tabs?: Tab<MainPage>[];
  open?: UiState['open'];
  sidebar: UiState['sidebar'];
  panel?: UiState['panel'];
  panelPosition?: UiState['panelPosition'];
  collapsedViews?: string[];
  view: CalendarView;
  nDays: number;
  /** Directories the viewer switched off; new directories start visible. */
  unchecked: string[];
  expanded: string[];
  sectionHeights?: Record<string, number>;
}

export function persistable(s: UiState, allDirectoryIds: readonly string[]): PersistedUi {
  // The install consent lives only in memory, so its tab cannot be restored.
  const tabs = s.tabs.filter((t) => t.page !== 'install');
  return {
    page: s.page === 'install' ? 'calendar' : s.page,
    tabs,
    open: s.open,
    sidebar: s.sidebar,
    panel: s.panel,
    panelPosition: s.panelPosition,
    collapsedViews: [...s.collapsedViews],
    view: s.view,
    nDays: s.nDays,
    unchecked: s.checked === null ? [] : allDirectoryIds.filter((id) => !s.checked?.has(id)),
    expanded: [...s.expanded],
    sectionHeights: { ...s.sectionHeights },
  };
}
