/**
 * Directory tree operations (prompt 02 §8): pure functions over an adjacency-list snapshot.
 */
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { DirectoryNameSchema, type Directory } from '../model/entities.js';
import type { Item } from '../model/item.js';
import type { DirectoryId, ItemId } from '../ids/ids.js';
import { limits } from '../model/limits.js';
import type { Instant } from '../time/time.js';
import { keyBetween } from './sort-key.js';

/** All directories of one profile, by id (including soft-deleted ones). */
export type TreeSnapshot = ReadonlyMap<DirectoryId, Directory>;

export type TreeError = DomainError<
  'TREE_NAME_INVALID' | 'TREE_NAME_TAKEN' | 'TREE_CYCLE' | 'TREE_TOO_DEEP' | 'NOT_FOUND'
>;

export function treeOf(dirs: readonly Directory[]): TreeSnapshot {
  return new Map(dirs.map((d) => [d.id, d]));
}

const live = (d: Directory | undefined): d is Directory =>
  d !== undefined && d.deletedAt === undefined;

function checkName(
  tree: TreeSnapshot,
  parentId: DirectoryId | null,
  name: string,
  selfId?: DirectoryId,
): Result<string, TreeError> {
  const parsed = DirectoryNameSchema.safeParse(name);
  if (!parsed.success) {
    return err(
      domainError(
        'TREE_NAME_INVALID',
        parsed.error.issues[0]?.message ?? 'Invalid directory name',
        {
          name,
        },
      ),
    );
  }
  const lower = parsed.data.toLowerCase();
  for (const d of tree.values()) {
    if (
      d.deletedAt === undefined &&
      d.parentId === parentId &&
      d.id !== selfId &&
      d.name.toLowerCase() === lower
    ) {
      return err(
        domainError('TREE_NAME_TAKEN', `"${parsed.data}" already exists here.`, {
          name: parsed.data,
        }),
      );
    }
  }
  return ok(parsed.data);
}

/** Depth of a directory: root children are 1. Returns Infinity on a cycle. */
export function depthOf(tree: TreeSnapshot, id: DirectoryId | null): number {
  let depth = 0;
  let cur = id;
  const seen = new Set<DirectoryId>();
  while (cur !== null) {
    if (seen.has(cur)) return Infinity;
    seen.add(cur);
    depth++;
    cur = tree.get(cur)?.parentId ?? null;
  }
  return depth;
}

/** Height of the subtree below `id` (a leaf has height 1). */
function heightOf(
  tree: TreeSnapshot,
  id: DirectoryId,
  kids: Map<DirectoryId | null, Directory[]>,
): number {
  let max = 0;
  for (const c of kids.get(id) ?? []) max = Math.max(max, heightOf(tree, c.id, kids));
  return max + 1;
}

function childrenIndex(tree: TreeSnapshot): Map<DirectoryId | null, Directory[]> {
  const m = new Map<DirectoryId | null, Directory[]>();
  for (const d of tree.values()) {
    const list = m.get(d.parentId);
    if (list === undefined) m.set(d.parentId, [d]);
    else list.push(d);
  }
  return m;
}

/** Checks a new directory: name rules, sibling uniqueness, parent exists, depth limit. */
export function validateCreate(
  tree: TreeSnapshot,
  input: { parentId: DirectoryId | null; name: string },
): Result<string, TreeError> {
  if (input.parentId !== null && !live(tree.get(input.parentId))) {
    return err(domainError('NOT_FOUND', 'The parent directory does not exist.'));
  }
  if (depthOf(tree, input.parentId) + 1 > limits.maxDepth) {
    return err(
      domainError('TREE_TOO_DEEP', `Directories nest at most ${String(limits.maxDepth)} levels.`),
    );
  }
  return checkName(tree, input.parentId, input.name);
}

export function validateRename(
  tree: TreeSnapshot,
  id: DirectoryId,
  name: string,
): Result<string, TreeError> {
  const d = tree.get(id);
  if (!live(d)) return err(domainError('NOT_FOUND', 'The directory does not exist.'));
  return checkName(tree, d.parentId, name, id);
}

/** No cycles, the target exists and isn't deleted, depth ≤ `limits.maxDepth`, no sibling clash. */
export function validateMove(
  tree: TreeSnapshot,
  id: DirectoryId,
  newParentId: DirectoryId | null,
): Result<void, TreeError> {
  const d = tree.get(id);
  if (!live(d)) return err(domainError('NOT_FOUND', 'The directory does not exist.'));
  if (newParentId !== null) {
    if (!live(tree.get(newParentId))) {
      return err(domainError('NOT_FOUND', 'The destination does not exist.'));
    }
    if (newParentId === id || ancestors(tree, newParentId).some((a) => a.id === id)) {
      return err(domainError('TREE_CYCLE', 'A directory cannot move into itself.'));
    }
  }
  const kids = childrenIndex(tree);
  if (depthOf(tree, newParentId) + heightOf(tree, id, kids) > limits.maxDepth) {
    return err(
      domainError('TREE_TOO_DEEP', `Directories nest at most ${String(limits.maxDepth)} levels.`),
    );
  }
  const clash = checkName(tree, newParentId, d.name, id);
  return clash.ok ? ok(undefined) : err(clash.error);
}

/** Ancestors of `id`, nearest first (excluding `id`). */
export function ancestors(tree: TreeSnapshot, id: DirectoryId): Directory[] {
  const out: Directory[] = [];
  const seen = new Set<DirectoryId>([id]);
  let cur: DirectoryId | null = tree.get(id)?.parentId ?? null;
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    const d = tree.get(cur);
    if (d === undefined) break;
    out.push(d);
    cur = d.parentId;
  }
  return out;
}

/** All descendant ids of `id` (breadth first, excluding `id`), deleted ones included. */
export function descendants(tree: TreeSnapshot, id: DirectoryId): DirectoryId[] {
  const kids = childrenIndex(tree);
  const out: DirectoryId[] = [];
  const queue: DirectoryId[] = [id];
  for (const current of queue) {
    for (const c of kids.get(current) ?? []) {
      out.push(c.id);
      queue.push(c.id);
    }
  }
  return out;
}

/** `Career/Internships`: names from the top down. */
export function pathOf(tree: TreeSnapshot, id: DirectoryId): string {
  const d = tree.get(id);
  if (d === undefined) return '';
  return [...ancestors(tree, id).reverse(), d].map((x) => x.name).join('/');
}

/** Finds the live directory at a `/`-separated path (case-insensitive). `''` = root → `null`. */
export function resolvePath(tree: TreeSnapshot, path: string): DirectoryId | null | undefined {
  const parts = path
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  let parent: DirectoryId | null = null;
  const kids = childrenIndex(tree);
  for (const part of parts) {
    const lower = part.toLowerCase();
    const next: Directory | undefined = (kids.get(parent) ?? []).find(
      (d) => d.deletedAt === undefined && d.name.toLowerCase() === lower,
    );
    if (next === undefined) return undefined;
    parent = next.id;
  }
  return parent;
}

export interface DeletePlan {
  readonly directoryIds: DirectoryId[];
  readonly itemIds: ItemId[];
}

/** The soft-delete set: the directory, its live descendants and the live items inside them. */
export function planDelete(
  tree: TreeSnapshot,
  items: readonly Item[],
  id: DirectoryId,
): DeletePlan {
  const dirs = [id, ...descendants(tree, id)].filter((d) => live(tree.get(d)));
  const set = new Set(dirs);
  return {
    directoryIds: dirs,
    itemIds: items
      .filter((i) => i.deletedAt === undefined && i.directoryId !== null && set.has(i.directoryId))
      .map((i) => i.id),
  };
}

export interface RestorePlan extends DeletePlan {
  /** The original parent is gone (or deleted): the directory returns to the root. */
  readonly reparentToRoot: boolean;
  /** A new name when the old one is taken at the destination. */
  readonly renameTo?: string;
}

/**
 * The restore set for a trashed directory: itself plus the descendants and items that were
 * deleted in the same cascade (same `deletedAt`).
 */
export function planRestore(
  tree: TreeSnapshot,
  items: readonly Item[],
  id: DirectoryId,
): Result<RestorePlan, TreeError> {
  const d = tree.get(id);
  if (d?.deletedAt === undefined)
    return err(domainError('NOT_FOUND', 'That directory is not in the trash.'));
  const stamp = d.deletedAt;
  const dirs = [id, ...descendants(tree, id)].filter((x) => tree.get(x)?.deletedAt === stamp);
  const set = new Set(dirs);
  const parent = d.parentId === null ? undefined : tree.get(d.parentId);
  const reparentToRoot = d.parentId !== null && !live(parent);
  const newParent = reparentToRoot ? null : d.parentId;
  let renameTo: string | undefined;
  const taken = checkName(tree, newParent, d.name, id);
  if (!taken.ok) {
    let n = 2;
    for (;;) {
      const candidate = `${d.name} (${String(n)})`;
      if (checkName(tree, newParent, candidate, id).ok) {
        renameTo = candidate;
        break;
      }
      n++;
    }
  }
  return ok({
    directoryIds: dirs,
    itemIds: items
      .filter((i) => i.deletedAt === stamp && i.directoryId !== null && set.has(i.directoryId))
      .map((i) => i.id),
    reparentToRoot,
    ...(renameTo === undefined ? {} : { renameTo }),
  });
}

/** The deletion instant shared by a cascade (for display). */
export function deletedAtOf(tree: TreeSnapshot, id: DirectoryId): Instant | undefined {
  return tree.get(id)?.deletedAt;
}

/** Direct live children, ordered by `sortKey` then name. */
export function childrenOf(tree: TreeSnapshot, parentId: DirectoryId | null): Directory[] {
  const out: Directory[] = [];
  for (const d of tree.values())
    if (d.parentId === parentId && d.deletedAt === undefined) out.push(d);
  return out.sort((a, b) =>
    a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.name.localeCompare(b.name),
  );
}

/** A sort key that places a new directory last among its siblings. */
export function appendSortKey(tree: TreeSnapshot, parentId: DirectoryId | null): string {
  const kids = childrenOf(tree, parentId);
  const last = kids[kids.length - 1];
  return keyBetween(last?.sortKey ?? null, null);
}
