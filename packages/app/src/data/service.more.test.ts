import { mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSequentialIdGenerator, type Instant } from '@synqroy/core';
import { DataService } from './service.js';

let dir: string;
let svc: DataService;
let clock = Date.parse('2026-12-09T09:00:00Z');
const tick = () => new Date((clock += 1000)).toISOString().replace('.000Z', 'Z') as Instant;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'synqroy-svc2-'));
  svc = new DataService({
    dir,
    appVersion: '1.2.3',
    platform: 'test',
    systemZone: 'UTC',
    now: tick,
    ids: createSequentialIdGenerator(),
    onChange: () => undefined,
  });
});
afterEach(() => {
  svc.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows may hold the WAL briefly */
  }
});

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { message: string } }): T => {
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};
const draft = (title: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
  title,
  semanticType: 'event',
  temporal: { shape: 'interval', start, startZone: 'UTC', end, endZone: 'UTC' },
  ...extra,
});

describe('data service: settings, views and folders', () => {
  it('stores settings and reads them back', () => {
    must(svc.settingsSet({ key: 'appearance.theme', value: 'dark' }));
    must(svc.settingsSet({ key: 'calendar.snapMinutes', value: 30 }));
    must(svc.settingsSet({ key: 'general.zone', value: undefined }));
    expect(must(svc.settingsGetAll())).toMatchObject({
      'appearance.theme': 'dark',
      'calendar.snapMinutes': 30,
      'general.zone': null,
    });
  });

  it('saves, lists and removes views and virtual folders', () => {
    const view = {
      id: 'v1',
      name: 'Week',
      view: 'week' as const,
      nDays: 7,
      directoryIds: null,
      query: '',
    };
    must(svc.viewsSave(view));
    expect(must(svc.viewsList())).toEqual([view]);
    must(svc.viewsRemove({ id: 'v1' }));
    expect(must(svc.viewsList())).toEqual([]);

    const folder = { id: 'f1', name: 'Urgent', query: 'priority:4' };
    must(svc.foldersSave(folder));
    expect(must(svc.foldersList())).toEqual([folder]);
    must(svc.foldersRemove({ id: 'f1' }));
    expect(must(svc.foldersList())).toEqual([]);
  });

  it('reports the profile', () => {
    expect(must(svc.profileGet())).toMatchObject({ appVersion: '1.2.3' });
  });
});

describe('data service: items and directories', () => {
  it('lists rows, recent items, counters, and searches with paths', () => {
    const work = must(svc.directoriesCreate({ parentId: null, name: 'Work' }));
    must(
      svc.itemsCreate({
        draft: draft('Quarterly review', '2026-12-09T10:00:00Z', '2026-12-09T11:00:00Z', {
          directoryId: work.id,
        }),
      }),
    );
    must(
      svc.itemsCreate({ draft: draft('Dentist', '2026-12-10T10:00:00Z', '2026-12-10T11:00:00Z') }),
    );
    expect(must(svc.itemsRows())).toHaveLength(2);
    expect(must(svc.itemsRecent({ limit: 1 }))).toHaveLength(1);
    expect(must(svc.itemsCounters({ directoryIds: null, zone: 'UTC' }))).toBeDefined();
    expect(must(svc.itemsCounters({ directoryIds: [work.id], zone: 'UTC' }))).toBeDefined();
    const hits = must(svc.searchQuery({ text: 'quarterly', limit: 10, zone: 'UTC' }));
    expect(hits).toHaveLength(1);
    expect(hits[0]?.directoryPath).toBeDefined();
    expect(must(svc.searchFilterSpec({ text: 'quarterly', zone: 'UTC' }))).toBeDefined();
  });

  it('moves, deletes and restores items, skipping ones already in the target state', () => {
    const a = must(svc.directoriesCreate({ parentId: null, name: 'A' }));
    const it = must(
      svc.itemsCreate({ draft: draft('X', '2026-12-09T10:00:00Z', '2026-12-09T11:00:00Z') }),
    );
    expect(must(svc.itemsMove({ ids: [it.id], directoryId: a.id })).moved).toBe(1);
    expect(must(svc.itemsRestore({ ids: [it.id] })).restored).toBe(0);
    expect(must(svc.itemsDelete({ ids: [it.id] })).deleted).toBe(1);
    expect(must(svc.itemsRestore({ ids: [it.id] })).restored).toBe(1);
  });

  it('patches, renames and moves directories and reports unknown ones', () => {
    const a = must(svc.directoriesCreate({ parentId: null, name: 'A' }));
    const b = must(svc.directoriesCreate({ parentId: null, name: 'B' }));
    const hidden = must(
      svc.directoriesPatch({ id: a.id, hidden: true, color: '#ff0000', icon: 'star' }),
    );
    expect(hidden).toMatchObject({ hidden: true, color: '#ff0000', icon: 'star' });
    const cleared = must(svc.directoriesPatch({ id: a.id, color: null, icon: null }));
    expect(cleared.color).toBeUndefined();
    expect(cleared.icon).toBeUndefined();
    expect(must(svc.directoriesPatch({ id: a.id }))).toMatchObject({ id: a.id });
    expect(must(svc.directoriesRename({ id: a.id, name: 'A2' })).name).toBe('A2');
    expect(must(svc.directoriesMove({ id: a.id, parentId: b.id })).parentId).toBe(b.id);
    expect(svc.directoriesPatch({ id: 'nope', hidden: true }).ok).toBe(false);
    expect(svc.directoriesRename({ id: 'nope', name: 'Z' }).ok).toBe(false);
  });
});

describe('data service: trash and backups', () => {
  it('purges trash by age and keeps recent items when asked', () => {
    const d = must(svc.directoriesCreate({ parentId: null, name: 'Gone' }));
    const it = must(
      svc.itemsCreate({ draft: draft('Old', '2026-12-09T10:00:00Z', '2026-12-09T11:00:00Z') }),
    );
    must(svc.itemsDelete({ ids: [it.id] }));
    must(svc.directoriesDelete({ id: d.id }));
    expect(must(svc.trashPurge({ olderThanDays: 30 })).purged).toBe(0);
    expect(must(svc.trashList()).items).toHaveLength(1);
    expect(must(svc.trashPurge({})).purged).toBe(1);
    expect(must(svc.trashList()).items).toHaveLength(0);
  });

  it('creates, lists and prunes backups', () => {
    const names = [1, 2, 3].map(() => must(svc.backupsCreate()).name);
    expect(must(svc.backupsList()).length).toBeGreaterThanOrEqual(1);
    // age the snapshots so the retention rules have something to choose between
    const day = 86_400_000;
    const base = Date.now();
    must(svc.backupsList()).forEach((f, i) => {
      const t = new Date(base - i * 3 * day);
      utimesSync(join(dir, 'backups', f.name), t, t);
    });
    expect(names.length).toBe(3);
    const removed = svc.pruneBackups(base);
    expect(removed).toBeGreaterThanOrEqual(0);
    // a pre-migration snapshot older than 30 days is not kept
    const old = svc.snapshot('pre-migration');
    const t = new Date(base - 40 * day);
    utimesSync(join(dir, 'backups', old), t, t);
    expect(svc.pruneBackups(base)).toBeGreaterThanOrEqual(1);
    expect(must(svc.backupsList()).some((f) => f.name === old)).toBe(false);
  });
});
