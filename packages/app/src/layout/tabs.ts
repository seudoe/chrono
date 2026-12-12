/**
 * The tabs of the main view. The calendar is not one of them: it is always there. Pinned tabs come
 * first and stay loaded; the others are unloaded once nobody has looked at them for a while.
 */

export interface Tab<P extends string = string> {
  readonly page: P;
  readonly pinned: boolean;
}

export const HOME = 'calendar';

/** How long an unpinned tab stays loaded after it was last on screen. */
export const IDLE_MS = 10 * 60 * 1000;

export function openTab<P extends string>(tabs: readonly Tab<P>[], page: P): readonly Tab<P>[] {
  if (page === HOME || tabs.some((t) => t.page === page)) return tabs;
  return [...tabs, { page, pinned: false }];
}

/** Closing the tab on screen shows its right neighbour, else its left one, else the calendar. */
export function closeTab<P extends string>(
  tabs: readonly Tab<P>[],
  active: P | typeof HOME,
  page: P,
): { readonly tabs: readonly Tab<P>[]; readonly active: P | typeof HOME } {
  const at = tabs.findIndex((t) => t.page === page);
  if (at < 0) return { tabs, active };
  const rest = tabs.filter((t) => t.page !== page);
  const next = active === page ? (rest[at]?.page ?? rest[at - 1]?.page ?? HOME) : active;
  return { tabs: rest, active: next };
}

/** A newly pinned tab goes after the other pinned ones; an unpinned one before the rest. */
export function togglePin<P extends string>(tabs: readonly Tab<P>[], page: P): readonly Tab<P>[] {
  const tab = tabs.find((t) => t.page === page);
  if (tab === undefined) return tabs;
  const rest = tabs.filter((t) => t.page !== page);
  const pinned = rest.filter((t) => t.pinned);
  const others = rest.filter((t) => !t.pinned);
  return [...pinned, { page, pinned: !tab.pinned }, ...others];
}

/** When each loaded tab was last on screen. A tab that is not here is unloaded. */
export type Loaded = Readonly<Record<string, number>>;

/**
 * Which tabs are loaded now: the one on screen, every pinned one, and those looked at recently.
 * `left` is the tab just switched away from, whose idle time starts now.
 */
export function keepLoaded(
  loaded: Loaded,
  tabs: readonly Tab[],
  active: string,
  now: number,
  left?: string,
): Loaded {
  const next: Record<string, number> = {};
  const pins = new Map(tabs.map((t) => [t.page, t.pinned]));
  // Loaded ones keep their order: moving an iframe in the document would reload it.
  for (const page of new Set([...Object.keys(loaded), ...pins.keys()])) {
    const pinned = pins.get(page);
    if (pinned === undefined) continue;
    const seen = page === active || pinned || page === left ? now : loaded[page];
    if (seen !== undefined && now - seen < IDLE_MS) next[page] = seen;
  }
  return next;
}
