/**
 * Where each tab (view) is: the containers of the sidebar and of the panel, and the views in each
 * (prompt 15 §2, §3). Pure functions over plain data, so desktop and web share them and the server
 * can keep the result as one document.
 */
import { z } from 'zod';

export type Place = 'sidebar' | 'panel';
export const PLACES: readonly Place[] = ['sidebar', 'panel'];

export interface Container {
  /** Never changes while the container exists; the look comes from `views[0]`. */
  readonly id: string;
  readonly views: readonly string[];
}

export interface Layout {
  readonly sidebar: readonly Container[];
  readonly panel: readonly Container[];
}

/** What the app knows about a view before the person has moved it. */
export interface ViewDef {
  readonly id: string;
  readonly place: Place;
  /** The container it starts in; views that share one start together, in this order. */
  readonly container: string;
}

const Id = z.string().min(1).max(160);
const ContainerSchema = z.object({ id: Id, views: z.array(Id).min(1).max(100) }).strict();
export const LayoutSchema = z
  .object({
    sidebar: z.array(ContainerSchema).max(60),
    panel: z.array(ContainerSchema).max(60),
  })
  .strict();

export const EMPTY: Layout = { sidebar: [], panel: [] };

/** A stored layout, or `undefined` when it is missing, damaged or has a view twice. */
export function parseLayout(value: unknown): Layout | undefined {
  const parsed = LayoutSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const seenViews = new Set<string>();
  const seenContainers = new Set<string>();
  for (const place of PLACES) {
    for (const c of parsed.data[place]) {
      if (seenContainers.has(c.id)) return undefined;
      seenContainers.add(c.id);
      for (const v of c.views) {
        if (seenViews.has(v)) return undefined;
        seenViews.add(v);
      }
    }
  }
  return parsed.data;
}

export const containersOf = (layout: Layout, place: Place): readonly Container[] => layout[place];

export function find(
  layout: Layout,
  viewId: string,
): { place: Place; container: Container; index: number } | undefined {
  for (const place of PLACES) {
    for (const container of layout[place]) {
      const index = container.views.indexOf(viewId);
      if (index >= 0) return { place, container, index };
    }
  }
  return undefined;
}

export function findContainer(
  layout: Layout,
  containerId: string,
): { place: Place; container: Container; index: number } | undefined {
  for (const place of PLACES) {
    const index = layout[place].findIndex((c) => c.id === containerId);
    const container = layout[place][index];
    if (container !== undefined) return { place, container, index };
  }
  return undefined;
}

const without = (layout: Layout, viewId: string): Layout => {
  const strip = (list: readonly Container[]): Container[] =>
    list
      .map((c) =>
        c.views.includes(viewId) ? { ...c, views: c.views.filter((v) => v !== viewId) } : c,
      )
      .filter((c) => c.views.length > 0);
  return { sidebar: strip(layout.sidebar), panel: strip(layout.panel) };
};

const insert = <T>(list: readonly T[], index: number, item: T): T[] => {
  const next = [...list];
  next.splice(Math.max(0, Math.min(next.length, index)), 0, item);
  return next;
};

/** An id not used by any container, starting from `base`. */
function freshId(layout: Layout, base: string): string {
  const used = new Set([...layout.sidebar, ...layout.panel].map((c) => c.id));
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base}~${String(n)}`)) return `${base}~${String(n)}`;
}

/** The layout a person starts with, from the views the app has. */
export function defaultLayout(defs: readonly ViewDef[]): Layout {
  return reconcile(undefined, defs);
}

/**
 * Makes a stored layout fit the views that exist now: views that are gone are dropped, new views go
 * to where their definition says (after what is already there), and empty containers disappear.
 */
export function reconcile(stored: Layout | undefined, defs: readonly ViewDef[]): Layout {
  const known = new Map(defs.map((d) => [d.id, d]));
  let layout: Layout = EMPTY;
  if (stored !== undefined) {
    const keep = (list: readonly Container[]): Container[] =>
      list
        .map((c) => ({ ...c, views: c.views.filter((v) => known.has(v)) }))
        .filter((c) => c.views.length > 0);
    layout = { sidebar: keep(stored.sidebar), panel: keep(stored.panel) };
  }
  for (const def of defs) {
    if (find(layout, def.id) !== undefined) continue;
    const existing = layout[def.place].find((c) => c.id === def.container);
    layout =
      existing === undefined
        ? {
            ...layout,
            [def.place]: [
              ...layout[def.place],
              { id: freshId(layout, def.container), views: [def.id] },
            ],
          }
        : {
            ...layout,
            [def.place]: layout[def.place].map((c) =>
              c === existing ? { ...c, views: [...c.views, def.id] } : c,
            ),
          };
  }
  return layout;
}

export type Target =
  /** Into an existing container, before the view at `index` (or last). */
  | { readonly container: string; readonly index?: number }
  /** Into a new container of `place`, at position `index` among that place's containers (or last). */
  | { readonly place: Place; readonly index?: number };

/** Moves one view. A view dropped where it already is changes nothing. */
export function moveView(layout: Layout, viewId: string, target: Target): Layout {
  const from = find(layout, viewId);
  if (from === undefined) return layout;
  if ('container' in target) {
    const dest = findContainer(layout, target.container);
    if (dest === undefined) return layout;
    const index = target.index ?? dest.container.views.length;
    // Taking the view out first moves what follows it up by one.
    const shift = from.container.id === dest.container.id && from.index < index ? index - 1 : index;
    const stripped = without(layout, viewId);
    const into = findContainer(stripped, target.container);
    if (into === undefined) return layout;
    const next = {
      ...stripped,
      [into.place]: stripped[into.place].map((c) =>
        c.id === target.container ? { ...c, views: insert(c.views, shift, viewId) } : c,
      ),
    };
    return same(next, layout) ? layout : next;
  }
  const stripped = without(layout, viewId);
  const id =
    from.container.views.length === 1 ? from.container.id : freshId(stripped, `c:${viewId}`);
  const list = stripped[target.place];
  const next = {
    ...stripped,
    [target.place]: insert(list, target.index ?? list.length, { id, views: [viewId] }),
  };
  return same(next, layout) ? layout : next;
}

/** Moves a whole container (dragging its icon or title) to a place and position. */
export function moveContainer(
  layout: Layout,
  containerId: string,
  place: Place,
  index?: number,
): Layout {
  const from = findContainer(layout, containerId);
  if (from === undefined) return layout;
  const stripped: Layout = {
    ...layout,
    [from.place]: layout[from.place].filter((c) => c.id !== containerId),
  };
  const list = stripped[place];
  const shift =
    from.place === place && index !== undefined && from.index < index ? index - 1 : index;
  const next = {
    ...stripped,
    [place]: insert(list, shift ?? list.length, from.container),
  };
  return same(next, layout) ? layout : next;
}

function same(a: Layout, b: Layout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Puts a view first in its container, so the container shows it. */
export function bringToTop(layout: Layout, viewId: string): Layout {
  const at = find(layout, viewId);
  if (at === undefined || at.index === 0) return layout;
  return {
    ...layout,
    [at.place]: layout[at.place].map((c) =>
      c.id === at.container.id
        ? { ...c, views: [viewId, ...c.views.filter((v) => v !== viewId)] }
        : c,
    ),
  };
}

/** Moves a view one step within its container, or a container one step within its place. */
export function nudge(layout: Layout, viewId: string, by: -1 | 1): Layout {
  const at = find(layout, viewId);
  if (at === undefined) return layout;
  const to = at.index + by;
  if (to < 0 || to >= at.container.views.length) return layout;
  const views = [...at.container.views];
  [views[at.index], views[to]] = [views[to] ?? viewId, views[at.index] ?? viewId];
  return {
    ...layout,
    [at.place]: layout[at.place].map((c) => (c.id === at.container.id ? { ...c, views } : c)),
  };
}
