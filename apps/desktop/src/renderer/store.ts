import { create } from 'zustand';
import type { CalendarView } from '@chrono/ui-kit';
import type { PlainDate } from '@chrono/core';

export type ActivityId =
  'calendar' | 'search' | 'extensions' | 'devtools' | 'settings' | `view:${string}`;
export type SecondaryTab = 'details' | 'assistant';

export interface Selection {
  readonly itemId: string | null;
  readonly seriesRecurrenceId?: string | undefined;
}

export interface UiState {
  // layout
  activity: ActivityId;
  sidebar: { size: number; collapsed: boolean };
  secondary: { size: number; collapsed: boolean };
  secondaryTab: SecondaryTab;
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
  // selection and editing
  selection: Selection;
  editing: boolean;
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
  activity: 'calendar',
  sidebar: { size: 300, collapsed: false },
  secondary: { size: 360, collapsed: true },
  secondaryTab: 'details',
  focusMode: false,
  view: 'week',
  date: null,
  nDays: 4,
  checked: null,
  expanded: new Set(),
  sectionHeights: {},
  explorerSelection: new Set(),
  selection: { itemId: null },
  editing: false,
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
      secondary: itemId === null ? s.secondary : { ...s.secondary, collapsed: false },
      secondaryTab: itemId === null ? s.secondaryTab : 'details',
    }));
  },
}));

/** The part of UI state that survives restarts (prompt 04 §3), stored through settings. */
export interface PersistedUi {
  activity: ActivityId;
  sidebar: UiState['sidebar'];
  secondary: UiState['secondary'];
  view: CalendarView;
  nDays: number;
  /** Directories the viewer switched off; new directories start visible. */
  unchecked: string[];
  expanded: string[];
  sectionHeights?: Record<string, number>;
}

export function persistable(s: UiState, allDirectoryIds: readonly string[]): PersistedUi {
  return {
    activity: s.activity,
    sidebar: s.sidebar,
    secondary: s.secondary,
    view: s.view,
    nDays: s.nDays,
    unchecked: s.checked === null ? [] : allDirectoryIds.filter((id) => !s.checked?.has(id)),
    expanded: [...s.expanded],
    sectionHeights: { ...s.sectionHeights },
  };
}
