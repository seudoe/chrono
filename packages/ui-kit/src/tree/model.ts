import type { Priority, SemanticType } from '@synqroy/core';
import type { IconName } from '../icons/Icon.js';
import type { ItemColorId } from '../tokens/tokens.generated.js';

/** A directory row. Its checkbox sums up everything inside it (decision G-Q9). */
export interface TreeDirectory {
  readonly kind: 'directory';
  readonly id: string;
  readonly name: string;
  readonly color?: ItemColorId | undefined;
  readonly children: readonly TreeNode[];
  /** Count badge (e.g. items in the directory). */
  readonly count?: number | undefined;
  /** Name of the extension that mounts this directory (extension badge). */
  readonly managedBy?: string | undefined;
  /** Read-only for the viewer (lock glyph). */
  readonly isReadOnly?: boolean | undefined;
}

/** State cues of an item row (prompt 03 §2.7); each one has a glyph and words, never colour alone. */
export interface TreeItemState {
  readonly priority?: Priority | undefined;
  readonly tentative?: boolean | undefined;
  readonly cancelled?: boolean | undefined;
  readonly completed?: boolean | undefined;
  readonly overdue?: boolean | undefined;
  readonly pendingSync?: boolean | undefined;
  readonly failedSave?: boolean | undefined;
  readonly managedBy?: string | undefined;
  /** Logo of the extension named by `managedBy`, as an image address. */
  readonly logo?: string | undefined;
  readonly isReadOnly?: boolean | undefined;
}

/** An item row ("events as files"). */
export interface TreeItem extends TreeItemState {
  readonly kind: 'item';
  readonly id: string;
  readonly name: string;
  readonly type: SemanticType;
  /** Compact date, already formatted by the app in the user's locale ("5 Dec"). */
  readonly date?: string | undefined;
  readonly color?: ItemColorId | undefined;
  readonly shade?: 'pale' | 'faint' | undefined;
  readonly missed?: boolean | undefined;
  /** Over and not repeating: drawn greyed. */
  readonly past?: boolean | undefined;
  /** Whether the item is drawn on the calendar. Given, the row has a checkbox. */
  readonly visible?: boolean | undefined;
}

export type TreeNode = TreeDirectory | TreeItem;

/** One visible row after flattening. */
export interface TreeRow {
  readonly node: TreeNode;
  /** 1-based, as `aria-level`. */
  readonly level: number;
  readonly parentId: string | null;
  /** 1-based position among siblings and sibling count (`aria-posinset` / `aria-setsize`). */
  readonly posinset: number;
  readonly setsize: number;
  readonly expanded: boolean;
}

/** Visible rows in display order: children of expanded directories only. Iterative (deep trees). */
export function flattenTree(roots: readonly TreeNode[], expanded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const stack: {
    nodes: readonly TreeNode[];
    index: number;
    level: number;
    parentId: string | null;
  }[] = [{ nodes: roots, index: 0, level: 1, parentId: null }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (!top) break;
    const node = top.nodes[top.index];
    if (!node) {
      stack.pop();
      continue;
    }
    top.index += 1;
    const isOpen = node.kind === 'directory' && expanded.has(node.id);
    rows.push({
      node,
      level: top.level,
      parentId: top.parentId,
      posinset: top.index,
      setsize: top.nodes.length,
      expanded: isOpen,
    });
    if (isOpen && node.children.length > 0) {
      stack.push({ nodes: node.children, index: 0, level: top.level + 1, parentId: node.id });
    }
  }
  return rows;
}

/** Directory ids of a subtree, the root included. */
function subtreeDirectoryIds(dir: TreeDirectory): string[] {
  const out: string[] = [];
  const stack: TreeDirectory[] = [dir];
  for (let d = stack.pop(); d; d = stack.pop()) {
    out.push(d.id);
    for (const c of d.children) if (c.kind === 'directory') stack.push(c);
  }
  return out;
}

export type Visibility = 'checked' | 'unchecked' | 'mixed';

/**
 * Tri-state visibility of every directory (G-Q9): checked when everything in it is drawn on the
 * calendar (its directory subtree checked and no item in it unchecked), unchecked when none of
 * the subtree is checked, mixed otherwise. One post-order pass.
 */
export function visibilityStates(
  roots: readonly TreeNode[],
  checked: ReadonlySet<string>,
): Map<string, Visibility> {
  const states = new Map<string, Visibility>();
  const visit = (dir: TreeDirectory): { all: boolean; any: boolean } => {
    // A folder that only holds folders has nothing of its own to show: they decide its box.
    const own =
      dir.children.some((c) => c.kind !== 'directory') ||
      !dir.children.some((c) => c.kind === 'directory');
    let all = !own || checked.has(dir.id);
    let any = own && checked.has(dir.id);
    for (const c of dir.children) {
      if (c.kind !== 'directory') {
        if (c.visible === false) all = false;
        continue;
      }
      const r = visit(c);
      all &&= r.all;
      any ||= r.any;
    }
    states.set(dir.id, all ? 'checked' : any ? 'mixed' : 'unchecked');
    return { all, any };
  };
  for (const r of roots) if (r.kind === 'directory') visit(r);
  return states;
}

/** Toggle a directory: checked → uncheck its subtree; unchecked or mixed → check its subtree. */
export function toggleVisibility(
  dir: TreeDirectory,
  checked: ReadonlySet<string>,
  current: Visibility,
): Set<string> {
  const next = new Set(checked);
  const ids = subtreeDirectoryIds(dir);
  if (current === 'checked') for (const id of ids) next.delete(id);
  else for (const id of ids) next.add(id);
  return next;
}

/** The unchecked items anywhere inside a directory: checking it shows them again. */
export function hiddenItemIds(dir: TreeDirectory): string[] {
  const out: string[] = [];
  const stack: TreeNode[] = [...dir.children];
  for (let n = stack.pop(); n; n = stack.pop()) {
    if (n.kind === 'directory') stack.push(...n.children);
    else if (n.visible === false) out.push(n.id);
  }
  return out;
}

export interface ItemToggle {
  /** The directory that has to be checked for the item to show. */
  readonly check?: string;
  readonly show: readonly string[];
  readonly hide: readonly string[];
}

/**
 * Pressing an item's checkbox. An item in an unchecked directory reads as unchecked; checking it
 * checks the directory for that item alone, so the others beside it are unchecked first.
 */
export function toggleItem(
  item: TreeItem,
  parent: TreeDirectory | undefined,
  checked: ReadonlySet<string>,
): ItemToggle {
  const open = parent === undefined || checked.has(parent.id);
  if (open) {
    return item.visible === false ? { show: [item.id], hide: [] } : { show: [], hide: [item.id] };
  }
  return {
    check: parent.id,
    show: item.visible === false ? [item.id] : [],
    hide: parent.children.flatMap((c) =>
      c.kind === 'item' && c.id !== item.id && c.visible === true ? [c.id] : [],
    ),
  };
}

/** Ids of rows between two indices, inclusive, in display order. */
export function rangeIds(rows: readonly TreeRow[], a: number, b: number): string[] {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return rows.slice(lo, hi + 1).map((r) => r.node.id);
}

/**
 * Next row whose name starts with `query` (case- and accent-insensitive), searching after
 * `from` and wrapping. A repeated single letter cycles through matches.
 */
export function typeaheadIndex(
  rows: readonly TreeRow[],
  from: number,
  query: string,
  collator: Intl.Collator,
): number {
  const n = rows.length;
  const start = query.length > 1 ? from : from + 1;
  for (let k = 0; k < n; k += 1) {
    const i = (start + k) % n;
    const name = rows[i]?.node.name ?? '';
    if (collator.compare(name.slice(0, query.length), query) === 0) return i;
  }
  return -1;
}

/** Map of node id → node and id → parent id, for drop targets and "Move to…". */
export function indexTree(roots: readonly TreeNode[]): {
  readonly byId: Map<string, TreeNode>;
  readonly parentOf: Map<string, string | null>;
} {
  const byId = new Map<string, TreeNode>();
  const parentOf = new Map<string, string | null>();
  const stack: { node: TreeNode; parent: string | null }[] = roots.map((node) => ({
    node,
    parent: null,
  }));
  for (let e = stack.pop(); e; e = stack.pop()) {
    byId.set(e.node.id, e.node);
    parentOf.set(e.node.id, e.parent);
    if (e.node.kind === 'directory') {
      const parent = e.node.id;
      for (const c of e.node.children) stack.push({ node: c, parent });
    }
  }
  return { byId, parentOf };
}

/** True when `id` is `ancestor` or lies inside it (a directory can't move into itself). */
export function isWithin(
  id: string,
  ancestor: string,
  parentOf: ReadonlyMap<string, string | null>,
): boolean {
  for (
    let cur: string | null | undefined = id;
    cur !== null && cur !== undefined;
    cur = parentOf.get(cur)
  ) {
    if (cur === ancestor) return true;
  }
  return false;
}

/** A hover action on a row (pointer shortcut; also offer it in the context menu). */
export interface TreeRowAction {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
}
