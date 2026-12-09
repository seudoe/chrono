/**
 * Hierarchical access control (prompt 02 §9, decision A10). The owner always has full access to
 * their own data; ACLs govern other principals.
 *
 * `resolve` answers one question with a trace; `compileAccess` answers it for every item at once
 * in a shape a database can filter on. A differential property test keeps the two in agreement.
 */
import type { DirectoryId, ItemId } from '../ids/ids.js';
import type { Directory } from '../model/entities.js';
import type { Item, Namespace } from '../model/item.js';
import {
  LEVEL_CAPABILITY,
  READ_LEVELS,
  isReadLevel,
  principalKey,
  readRank,
  type Capability,
  type Grant,
  type Level,
  type Principal,
  type ReadLevel,
} from '../model/principal.js';
import { compareInstants, type Instant } from '../time/time.js';
import type { TreeSnapshot } from '../tree/tree.js';

/** What the user has approved for a non-owner principal. */
export interface PrincipalState {
  readonly status: 'active' | 'disabled' | 'quarantined' | 'revoked';
  /** Manifest ∩ approved capabilities (installation) or the AI settings (ai). */
  readonly capabilities: ReadonlySet<Capability>;
  /** The "manage own items" switch: enables the implicit manager grant. */
  readonly manageOwnItems: boolean;
}

/** Everything resolution reads. `aclVersion` bumps on any change, so caches can key on it. */
export interface AclContext {
  readonly aclVersion: number;
  readonly tree: TreeSnapshot;
  readonly grants: readonly Grant[];
  /** By `principalKey`. A principal with no entry has no capabilities. */
  readonly principals: ReadonlyMap<string, PrincipalState>;
  readonly safeMode: boolean;
  readonly now: Instant;
}

/** The parts of an item that matter for access. */
export type AclItem = Pick<Item, 'id' | 'directoryId' | 'managedBy' | 'deletedAt' | 'ownerScope'>;

export type TraceStep =
  | 'owner'
  | 'system'
  | 'global'
  | 'capability'
  | 'item'
  | 'manager'
  | 'directory'
  | 'root'
  | 'requires_read'
  | 'default';

/** Which step decided, shown in the permissions dashboard. */
export interface ResolutionTrace {
  readonly decision: 'allow' | 'deny';
  readonly step: TraceStep;
  readonly detail: string;
  readonly grantId?: string;
  readonly directoryId?: DirectoryId;
}

const allow = (
  step: TraceStep,
  detail: string,
  extra: Partial<ResolutionTrace> = {},
): ResolutionTrace => ({
  decision: 'allow',
  step,
  detail,
  ...extra,
});
const deny = (
  step: TraceStep,
  detail: string,
  extra: Partial<ResolutionTrace> = {},
): ResolutionTrace => ({
  decision: 'deny',
  step,
  detail,
  ...extra,
});

/** Read levels a write level needs, and write levels that also need `create` somewhere. */
const REQUIRES_READ: Partial<Record<Level, ReadLevel>> = {
  update: 'read_full',
  delete: 'read_basic',
  move: 'read_basic',
};

/** Levels the implicit manager grant covers (prompt 02 §9.2 step 3). */
function managerCovers(level: Level): boolean {
  return isReadLevel(level) || level === 'update' || level === 'delete';
}

function isOwner(principal: Principal, item: Pick<Item, 'ownerScope'>): boolean {
  return (
    principal.type === 'user' &&
    item.ownerScope.type === 'user' &&
    item.ownerScope.id === principal.id
  );
}

function active(g: Grant, now: Instant): boolean {
  return g.expiresAt === undefined || compareInstants(g.expiresAt, now) > 0;
}

interface Decision {
  readonly effect: 'allow' | 'deny';
  readonly grant: Grant;
}

/**
 * The decision of the grants at one node for one level. Read chain: allow at L allows L and
 * lower; deny at L denies L and higher. Same node, conflicting grants: deny wins.
 */
function decideAt(grants: readonly Grant[], level: Level): Decision | undefined {
  let allowed: Grant | undefined;
  for (const g of grants) {
    let hit: boolean;
    if (isReadLevel(level) && isReadLevel(g.level)) {
      hit =
        g.effect === 'allow'
          ? readRank(g.level) >= readRank(level)
          : readRank(g.level) <= readRank(level);
    } else {
      hit = g.level === level;
    }
    if (!hit) continue;
    if (g.effect === 'deny') return { effect: 'deny', grant: g };
    allowed ??= g;
  }
  return allowed === undefined ? undefined : { effect: 'allow', grant: allowed };
}

function ceilingAllows(state: PrincipalState, level: Level): boolean {
  if (isReadLevel(level)) {
    // A higher read capability covers every lower read level.
    return READ_LEVELS.some(
      (l) => readRank(l) >= readRank(level) && state.capabilities.has(LEVEL_CAPABILITY[l]),
    );
  }
  return state.capabilities.has(LEVEL_CAPABILITY[level]);
}

/** Indexes the grants of one principal by resource. Expired grants are dropped. */
class GrantIndex {
  readonly root: Grant[] = [];
  readonly dirs = new Map<DirectoryId, Grant[]>();
  readonly items = new Map<ItemId, Grant[]>();

  constructor(ctx: AclContext, principal: Principal) {
    const key = principalKey(principal);
    for (const g of ctx.grants) {
      if (principalKey(g.principal) !== key || !active(g, ctx.now)) continue;
      if (g.resource.type === 'root') this.root.push(g);
      else {
        const map = g.resource.type === 'directory' ? this.dirs : this.items;
        const id = g.resource.id as DirectoryId & ItemId;
        const list = map.get(id);
        if (list === undefined) map.set(id, [g]);
        else list.push(g);
      }
    }
  }
}

/** Steps 1–2: global restrictions and the capability ceiling. */
function gate(
  ctx: AclContext,
  principal: Principal,
  level: Level,
): { trace: ResolutionTrace } | { state: PrincipalState | undefined } {
  if (principal.type === 'service') {
    return { trace: allow('system', 'Trusted system actor') };
  }
  const state = ctx.principals.get(principalKey(principal));
  if (principal.type === 'installation' || principal.type === 'ai') {
    if (state === undefined) return { trace: deny('global', 'Unknown principal') };
    if (state.status !== 'active') return { trace: deny('global', `Principal is ${state.status}`) };
    if (principal.type === 'installation' && ctx.safeMode) {
      return { trace: deny('global', 'Safe mode: extensions have no access') };
    }
    if (!ceilingAllows(state, level)) {
      return { trace: deny('capability', `Not covered by the approved capabilities`) };
    }
  }
  return { state };
}

function walkDirectories(
  ctx: AclContext,
  index: GrantIndex,
  startDir: DirectoryId | null,
  level: Level,
): ResolutionTrace {
  const seen = new Set<DirectoryId>();
  let cur = startDir;
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    const d = decideAt(index.dirs.get(cur) ?? [], level);
    if (d !== undefined) {
      const extra = { grantId: d.grant.id, directoryId: cur };
      return d.effect === 'allow'
        ? allow('directory', 'Allowed by a directory grant', extra)
        : deny('directory', 'Denied by a directory grant', extra);
    }
    cur = ctx.tree.get(cur)?.parentId ?? null;
  }
  const r = decideAt(index.root, level);
  if (r !== undefined) {
    return r.effect === 'allow'
      ? allow('root', 'Allowed by a root grant', { grantId: r.grant.id })
      : deny('root', 'Denied by a root grant', { grantId: r.grant.id });
  }
  return deny('default', 'No grant applies');
}

function resolveRaw(
  ctx: AclContext,
  index: GrantIndex,
  principal: Principal,
  state: PrincipalState | undefined,
  item: AclItem,
  level: Level,
): ResolutionTrace {
  if (item.deletedAt !== undefined) return deny('global', 'The item is deleted');
  // Step 4 (with the implicit manager grant as an item-level allow that an explicit deny beats).
  const own = decideAt(index.items.get(item.id) ?? [], level);
  if (own?.effect === 'deny') {
    return deny('item', 'Denied by an item grant', { grantId: own.grant.id });
  }
  if (own?.effect === 'allow') {
    return allow('item', 'Allowed by an item grant', { grantId: own.grant.id });
  }
  if (
    principal.type === 'installation' &&
    state?.manageOwnItems === true &&
    item.managedBy === principal.id &&
    managerCovers(level)
  ) {
    return allow('manager', 'The extension manages this item');
  }
  return walkDirectories(ctx, index, item.directoryId, level);
}

/**
 * Can `principal` do `level` to `item`?
 *
 * Order: owner → global restrictions → capability ceiling → explicit item grant (and the implicit
 * manager grant) → nearest directory/root grant → default deny. Writes also need effective read
 * (`update` → read_full; `delete`/`move` → read_basic).
 */
export function resolve(
  ctx: AclContext,
  principal: Principal,
  item: AclItem,
  level: Level,
): { allowed: boolean; reason: ResolutionTrace } {
  const done = (t: ResolutionTrace): { allowed: boolean; reason: ResolutionTrace } => ({
    allowed: t.decision === 'allow',
    reason: t,
  });
  if (isOwner(principal, item)) return done(allow('owner', 'You own this item'));
  const g = gate(ctx, principal, level);
  if ('trace' in g) return done(g.trace);
  const index = new GrantIndex(ctx, principal);
  const first = resolveRaw(ctx, index, principal, g.state, item, level);
  if (first.decision === 'deny') return done(first);
  const need = REQUIRES_READ[level];
  if (need !== undefined) {
    const gr = gate(ctx, principal, need);
    if ('trace' in gr && gr.trace.decision === 'deny') {
      return done(deny('requires_read', `Needs ${need} access first`));
    }
    const r = resolveRaw(ctx, index, principal, 'state' in gr ? gr.state : undefined, item, need);
    if (r.decision === 'deny') return done(deny('requires_read', `Needs ${need} access first`));
  }
  return done(first);
}

/** Can `principal` do `level` (create / manage_directories / read…) inside `directoryId`? */
export function resolveInDirectory(
  ctx: AclContext,
  principal: Principal,
  directoryId: DirectoryId | null,
  level: Level,
): { allowed: boolean; reason: ResolutionTrace } {
  if (principal.type === 'user') return { allowed: true, reason: allow('owner', 'You own this') };
  const g = gate(ctx, principal, level);
  const t =
    'trace' in g
      ? g.trace
      : walkDirectories(ctx, new GrantIndex(ctx, principal), directoryId, level);
  return { allowed: t.decision === 'allow', reason: t };
}

/** Moving needs `move` on the item and `create` on the destination directory. */
export function resolveMove(
  ctx: AclContext,
  principal: Principal,
  item: AclItem,
  destination: DirectoryId | null,
): { allowed: boolean; reason: ResolutionTrace } {
  const m = resolve(ctx, principal, item, 'move');
  if (!m.allowed) return m;
  return resolveInDirectory(ctx, principal, destination, 'create');
}

/** The highest read level `principal` effectively has on `item`, or `null`. */
export function effectiveReadLevel(
  ctx: AclContext,
  principal: Principal,
  item: AclItem,
): ReadLevel | null {
  for (let i = READ_LEVELS.length - 1; i >= 0; i--) {
    const level = READ_LEVELS[i];
    if (level !== undefined && resolve(ctx, principal, item, level).allowed) return level;
  }
  return null;
}

/**
 * A database-friendly description of what a principal may touch at one level. Item is visible
 * when:
 * `all` ∨ `(directoryId ∈ allowDirs ∧ id ∉ denyItems)` ∨ `id ∈ allowItems` ∨
 * `(managedBy = managedInstallation ∧ managedAllowed ∧ id ∉ denyItems)` ∨
 * `(directoryId = null ∧ rootAllowed ∧ id ∉ denyItems)`; and, for write levels, also passes
 * `requires`. Deleted items are filtered by the caller (`deleted_at IS NULL`).
 */
export interface CompiledAccess {
  readonly aclVersion: number;
  readonly level: Level;
  /** Owner / trusted system actor: everything. */
  readonly all: boolean;
  readonly allowDirs: ReadonlySet<DirectoryId>;
  readonly rootAllowed: boolean;
  readonly denyItems: ReadonlySet<ItemId>;
  readonly allowItems: ReadonlySet<ItemId>;
  readonly managedInstallation: string | null;
  readonly managedAllowed: boolean;
  /** For write levels: the read access that must hold as well. */
  readonly requires?: CompiledAccess;
}

const NOTHING = (ctx: AclContext, level: Level): CompiledAccess => ({
  aclVersion: ctx.aclVersion,
  level,
  all: false,
  allowDirs: new Set(),
  rootAllowed: false,
  denyItems: new Set(),
  allowItems: new Set(),
  managedInstallation: null,
  managedAllowed: false,
});

/** Compiles access for one principal and level (see {@link CompiledAccess}). */
export function compileAccess(ctx: AclContext, principal: Principal, level: Level): CompiledAccess {
  if (principal.type === 'user' || principal.type === 'service') {
    return { ...NOTHING(ctx, level), all: true };
  }
  const g = gate(ctx, principal, level);
  if ('trace' in g) return NOTHING(ctx, level);
  const index = new GrantIndex(ctx, principal);

  // Directory decisions by inheritance, top-down.
  const kids = new Map<DirectoryId | null, Directory[]>();
  for (const d of ctx.tree.values()) {
    const list = kids.get(d.parentId);
    if (list === undefined) kids.set(d.parentId, [d]);
    else list.push(d);
  }
  const rootDecision = decideAt(index.root, level);
  const rootAllowed = rootDecision?.effect === 'allow';
  const allowDirs = new Set<DirectoryId>();
  const stack: { id: DirectoryId; inherited: boolean }[] = [];
  for (const d of kids.get(null) ?? []) stack.push({ id: d.id, inherited: rootAllowed });
  while (stack.length > 0) {
    const top = stack.pop();
    if (top === undefined) break;
    const own = decideAt(index.dirs.get(top.id) ?? [], level);
    const here = own === undefined ? top.inherited : own.effect === 'allow';
    if (here) allowDirs.add(top.id);
    for (const c of kids.get(top.id) ?? []) stack.push({ id: c.id, inherited: here });
  }

  const denyItems = new Set<ItemId>();
  const allowItems = new Set<ItemId>();
  for (const [id, grants] of index.items) {
    const d = decideAt(grants, level);
    if (d?.effect === 'deny') denyItems.add(id);
    else if (d?.effect === 'allow') allowItems.add(id);
  }

  const managedAllowed =
    principal.type === 'installation' && g.state?.manageOwnItems === true && managerCovers(level);

  const out: CompiledAccess = {
    aclVersion: ctx.aclVersion,
    level,
    all: false,
    allowDirs,
    rootAllowed,
    denyItems,
    allowItems,
    managedInstallation: principal.type === 'installation' ? principal.id : null,
    managedAllowed,
  };
  const need = REQUIRES_READ[level];
  return need === undefined ? out : { ...out, requires: compileAccess(ctx, principal, need) };
}

/** In-memory check of a compiled set (what the SQL filter computes); used by tests and small sets. */
export function compiledAllows(c: CompiledAccess, item: AclItem): boolean {
  if (item.deletedAt !== undefined && !c.all) return false;
  let ok: boolean;
  if (c.all) ok = true;
  else if (c.allowItems.has(item.id)) ok = true;
  else if (c.denyItems.has(item.id)) ok = false;
  else if (c.managedAllowed && item.managedBy !== null && item.managedBy === c.managedInstallation)
    ok = true;
  else if (item.directoryId === null) ok = c.rootAllowed;
  else ok = c.allowDirs.has(item.directoryId);
  return ok && (c.requires === undefined || compiledAllows(c.requires, item));
}

// ---- Projection ------------------------------------------------------------------------------------

export type ProjectedItem =
  | { readonly level: 'discover'; readonly id: ItemId }
  | (Pick<Item, 'id' | 'temporal' | 'availability'> & { readonly level: 'availability' })
  | (Pick<
      Item,
      | 'id'
      | 'temporal'
      | 'availability'
      | 'title'
      | 'semanticType'
      | 'status'
      | 'priority'
      | 'directoryId'
    > & { readonly level: 'read_basic' })
  | (Item & { readonly level: 'read_full' });

/**
 * Cuts an item down to what `level` allows. At `read_full`, other extensions' private metadata
 * namespaces are removed; the viewer's own and every public one stay.
 */
export function project(
  item: Item,
  level: ReadLevel,
  viewerNamespace: Namespace | null,
): ProjectedItem {
  switch (level) {
    case 'discover':
      return { level, id: item.id };
    case 'availability':
      return { level, id: item.id, temporal: item.temporal, availability: item.availability };
    case 'read_basic':
      return {
        level,
        id: item.id,
        temporal: item.temporal,
        availability: item.availability,
        title: item.title,
        semanticType: item.semanticType,
        status: item.status,
        priority: item.priority,
        directoryId: item.directoryId,
      };
    case 'read_full': {
      const metadata: Item['metadata'] = {};
      for (const [ns, entry] of Object.entries(item.metadata)) {
        if (entry.visibility === 'public' || ns === viewerNamespace) metadata[ns] = entry;
      }
      return { ...item, metadata, level };
    }
  }
}

// ---- Exposure --------------------------------------------------------------------------------------

export interface ExposureChange {
  readonly principal: Principal;
  readonly items: readonly {
    readonly id: ItemId;
    readonly before: ReadLevel | null;
    readonly after: ReadLevel;
  }[];
}

/**
 * Who gains read access if the world changes from `before` to `after` (a directory move, a new
 * grant): for each principal, the items whose effective read level rises. `itemsAfter` defaults
 * to `items` (use it when the change moves items).
 */
export function diffExposure(input: {
  readonly before: AclContext;
  readonly after: AclContext;
  readonly principals: readonly Principal[];
  readonly items: readonly AclItem[];
  readonly itemsAfter?: readonly AclItem[];
}): ExposureChange[] {
  const afterItems = new Map((input.itemsAfter ?? input.items).map((i) => [i.id, i]));
  const out: ExposureChange[] = [];
  for (const principal of input.principals) {
    const gained: { id: ItemId; before: ReadLevel | null; after: ReadLevel }[] = [];
    for (const item of input.items) {
      const b = effectiveReadLevel(input.before, principal, item);
      const a = effectiveReadLevel(input.after, principal, afterItems.get(item.id) ?? item);
      if (a !== null && (b === null || readRank(a) > readRank(b))) {
        gained.push({ id: item.id, before: b, after: a });
      }
    }
    if (gained.length > 0) out.push({ principal, items: gained });
  }
  return out;
}
