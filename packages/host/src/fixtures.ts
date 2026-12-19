/**
 * Test data for extension development: the same `profile.json` seeds the mock host and the
 * development window.
 */
import {
  OpBuilder,
  appendSortKey,
  newDirectoryId,
  newGrantId,
  newItemId,
  newOpGroupId,
  newOpId,
  treeOf,
  type DeviceId,
  type Directory,
  type DirectoryId,
  type Grant,
  type Item,
  type Level,
  type Operation,
  type Principal,
  type UserId,
} from '@synqroy/core';
import { z } from 'zod';
import { applyOperations, type PipelineDeps } from './pipeline.js';
import { listDirectories } from './queries.js';

export const FixtureSchema = z
  .object({
    $schema: z.string().optional(),
    /** Folders by path, for example `Career/Jobs`. Parents are made as needed. */
    directories: z.array(z.string().min(1)).default([]),
    /** Items as the calendar stores them; only `title` and `temporal` are needed. */
    items: z
      .array(
        z.looseObject({
          title: z.string(),
          directory: z.string().optional(),
        }),
      )
      .default([]),
  })
  .strict();
export type Fixture = z.input<typeof FixtureSchema>;

export interface Seeder {
  readonly deps: PipelineDeps;
  readonly userId: UserId;
  readonly deviceId: DeviceId;
}

function builder(s: Seeder, owner: Principal): OpBuilder {
  return new OpBuilder({
    actor: owner,
    deviceId: s.deviceId,
    groupId: newOpGroupId(s.deps.ids),
    now: s.deps.now(),
    newOpId: () => newOpId(s.deps.ids),
  });
}

function commit(s: Seeder, ops: Operation[]): void {
  const r = applyOperations(s.deps, { type: 'user', id: s.userId }, ops, { origin: 'ui' });
  if (!r.ok) throw new Error(r.error.message);
}

/** Every folder's path, for example `Career/Jobs`, with its id. */
export function directoryPaths(s: Seeder): Map<string, string> {
  const all = listDirectories(s.deps.db);
  const byId = new Map(all.map((d) => [d.id, d]));
  const path = (d: Directory): string => {
    const parent = d.parentId === null ? undefined : byId.get(d.parentId);
    return parent === undefined ? d.name : `${path(parent)}/${d.name}`;
  };
  return new Map(all.map((d) => [path(d), String(d.id)]));
}

/** The folder at `path`, creating it and its parents when missing. */
export function ensureDirectory(s: Seeder, path: string): string {
  let parent: string | null = null;
  let walked = '';
  for (const name of path.split('/').filter((n) => n !== '')) {
    walked = walked === '' ? name : `${walked}/${name}`;
    const existing = directoryPaths(s).get(walked);
    if (existing !== undefined) {
      parent = existing;
      continue;
    }
    const now = s.deps.now();
    const dir: Directory = {
      id: newDirectoryId(s.deps.ids),
      parentId: parent as DirectoryId | null,
      name,
      kind: 'normal' as const,
      sortKey: appendSortKey(
        treeOf(listDirectories(s.deps.db, true)),
        parent as DirectoryId | null,
      ),
      hidden: false,
      ownerScope: { type: 'user' as const, id: s.userId },
      revision: 0,
      createdAt: now,
      updatedAt: now,
    };
    commit(s, [builder(s, { type: 'user', id: s.userId }).createDirectory(dir)]);
    parent = dir.id;
  }
  if (parent === null) throw new Error('A folder path is empty.');
  return parent;
}

export function seedFixture(s: Seeder, fixture: unknown): void {
  const parsed = FixtureSchema.parse(fixture);
  for (const path of parsed.directories) ensureDirectory(s, path);
  for (const { directory, ...draft } of parsed.items) {
    const now = s.deps.now();
    const owner = { type: 'user', id: s.userId } as const;
    const item = {
      semanticType: 'event',
      tags: [],
      availability: 'busy',
      priority: 2,
      status: 'planned',
      metadata: {},
      ...draft,
      directoryId: directory === undefined ? null : ensureDirectory(s, directory),
      id: newItemId(s.deps.ids),
      ownerScope: owner,
      createdBy: owner,
      source: { kind: 'personal' },
      managedBy: null,
      syncMode: 'none',
      revision: 0,
      createdAt: now,
      updatedAt: now,
    } as unknown as Item;
    commit(s, [builder(s, owner).createItem(item)]);
  }
}

/** Gives an extension a level on a folder, as the person would in the app. */
export function grantDirectory(
  s: Seeder,
  extensionId: string,
  grant: { directory: string; level: Level; effect?: 'allow' | 'deny' },
): string {
  const owner = { type: 'user', id: s.userId } as const;
  const g: Grant = {
    id: newGrantId(s.deps.ids),
    principal: { type: 'installation', id: extensionId as never },
    resource: { type: 'directory', id: ensureDirectory(s, grant.directory) as DirectoryId },
    level: grant.level,
    effect: grant.effect ?? 'allow',
    grantedBy: owner,
    grantedAt: s.deps.now(),
    reason: 'Granted for testing.',
  };
  commit(s, [builder(s, owner).setGrant(null, g)]);
  return String(g.id);
}

/** The person moves an item to the Trash. */
export function trashItem(s: Seeder, item: Item): void {
  const owner: Principal = { type: 'user', id: s.userId };
  const r = applyOperations(s.deps, owner, [builder(s, owner).deleteItem(item)], { origin: 'ui' });
  if (!r.ok) throw new Error(r.error.message);
}
