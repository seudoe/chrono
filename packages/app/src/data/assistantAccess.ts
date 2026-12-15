/**
 * What the assistant may see and do (prompt 09 §3). It is a principal like an extension: the same
 * grants, the same inheritance. With nothing set, it has full access; the user takes away.
 */
import {
  OpBuilder,
  newGrantId,
  newOpGroupId,
  newOpId,
  principalKey,
  treeOf,
  type AclContext,
  type Capability,
  type Directory,
  type DirectoryId,
  type Grant,
  type Instant,
  type UserId,
  type DeviceId,
  type Level,
} from '@kalends/core';
import { loadAclContext } from '@kalends/host/authorize';
import type { Db } from '@kalends/host/db';
import { applyOperations, type PipelineDeps } from '@kalends/host/pipeline';
import { listDirectories } from '@kalends/host/queries';

export interface WriteDeps extends PipelineDeps {
  readonly userId: UserId;
  readonly deviceId: DeviceId;
}

export const ACCESS_LEVELS = ['inherit', 'full', 'read', 'busy', 'none'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export interface AiCapabilities {
  readonly create: boolean;
  readonly update: boolean;
  readonly delete: boolean;
  readonly move: boolean;
}
const ALL: AiCapabilities = { create: true, update: true, delete: true, move: true };

const READS: Capability[] = [
  'items.discover',
  'items.availability',
  'items.read.basic',
  'items.read.full',
];
const WRITE_LEVELS: Level[] = [
  'create',
  'update',
  'delete',
  'move',
  'manage_alerts',
  'manage_directories',
];

export function aiCapabilities(db: Db): AiCapabilities {
  const raw = db.get("SELECT value FROM meta WHERE key = 'ai_capabilities'")?.value;
  return typeof raw === 'string' ? { ...ALL, ...(JSON.parse(raw) as AiCapabilities) } : ALL;
}
export function setAiCapabilities(db: Db, value: AiCapabilities): void {
  db.run("INSERT OR REPLACE INTO meta(key, value) VALUES ('ai_capabilities', ?)", [
    JSON.stringify(value),
  ]);
}

const grant = (
  id: string,
  resource: Grant['resource'],
  level: Level,
  effect: 'allow' | 'deny',
  at: Instant,
): Grant => ({
  id: id as Grant['id'],
  principal: { type: 'ai' },
  resource,
  level,
  effect,
  grantedBy: { type: 'service', id: 'kalends' },
  grantedAt: at,
});

/** The ACL context with the assistant in it. `adding` are folders about to be created. */
export function aiContext(db: Db, now: Instant, adding: readonly Directory[] = []): AclContext {
  const base = loadAclContext(db, now);
  const can = aiCapabilities(db);
  const capabilities = new Set<Capability>(READS);
  if (can.create) {
    capabilities.add('items.create');
    capabilities.add('directories.manage');
  }
  if (can.update) {
    capabilities.add('items.update');
    capabilities.add('alerts.manage');
  }
  if (can.delete) capabilities.add('items.delete');
  if (can.move) capabilities.add('items.move');
  const principals = new Map(base.principals);
  principals.set(principalKey({ type: 'ai' }), {
    status: 'active',
    capabilities,
    manageOwnItems: false,
  });
  // The default is not stored: nothing to migrate, and nothing to forget to create.
  const defaults = (['read_full', ...WRITE_LEVELS] as Level[]).map((level, i) =>
    grant(`ai-default-${String(i)}`, { type: 'root' }, level, 'allow', now),
  );
  return {
    ...base,
    principals,
    grants: [...base.grants, ...defaults],
    tree: adding.length === 0 ? base.tree : treeOf([...listDirectories(db, true), ...adding]),
  };
}

const wanted = (level: AccessLevel): [Level, 'allow' | 'deny'][] => {
  const writes = (effect: 'allow' | 'deny'): [Level, 'allow' | 'deny'][] =>
    WRITE_LEVELS.map((l) => [l, effect]);
  switch (level) {
    case 'inherit':
      return [];
    case 'full':
      return [['read_full', 'allow'], ...writes('allow')];
    case 'read':
      return [['read_full', 'allow'], ...writes('deny')];
    case 'busy':
      return [['availability', 'allow'], ['read_basic', 'deny'], ...writes('deny')];
    case 'none':
      return [['discover', 'deny'], ...writes('deny')];
  }
};

const aiGrants = (db: Db, directoryId: string): Grant[] =>
  db
    .all('SELECT json FROM grants')
    .map((r) => JSON.parse(String(r.json)) as Grant)
    .filter(
      (g) =>
        g.principal.type === 'ai' &&
        g.resource.type === 'directory' &&
        g.resource.id === directoryId,
    );

/** What was chosen on this folder itself. */
export function accessOf(db: Db, directoryId: string): AccessLevel {
  const grants = aiGrants(db, directoryId);
  if (grants.length === 0) return 'inherit';
  const has = (level: Level, effect: 'allow' | 'deny'): boolean =>
    grants.some((g) => g.level === level && g.effect === effect);
  if (has('discover', 'deny')) return 'none';
  if (has('read_basic', 'deny')) return 'busy';
  return has('create', 'deny') ? 'read' : 'full';
}

/** Runs as the owner: these are ordinary grants, shown and undone like any other. */
export function setAccess(deps: WriteDeps, directoryId: string, level: AccessLevel): void {
  const owner = { type: 'user' as const, id: deps.userId };
  const b = new OpBuilder({
    actor: owner,
    deviceId: deps.deviceId,
    groupId: newOpGroupId(deps.ids),
    now: deps.now(),
    newOpId: () => newOpId(deps.ids),
  });
  const ops = aiGrants(deps.db, directoryId).map((g) => b.removeGrant(g));
  for (const [what, effect] of wanted(level)) {
    ops.push(
      b.setGrant(null, {
        ...grant(
          newGrantId(deps.ids),
          { type: 'directory', id: directoryId as DirectoryId },
          what,
          effect,
          deps.now(),
        ),
        grantedBy: owner,
      }),
    );
  }
  if (ops.length === 0) return;
  const r = applyOperations(deps, owner, ops, { origin: 'ui' });
  if (!r.ok) throw new Error(r.error.message);
}
