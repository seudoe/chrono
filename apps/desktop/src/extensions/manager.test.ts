import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSequentialIdGenerator, ok, err } from '@synqroy/core';
import { makeZip } from '../../test/zip.js';
import { adminOp } from '@synqroy/app/data/extAdmin';
import { DataService } from '@synqroy/app/data/service';
import { ExtensionManager } from '@synqroy/app/extensions/manager';
import { type HostSupervisor } from '@synqroy/app/extensions/supervisor';

let dir: string;
let svc: DataService;
let mgr: ExtensionManager;
let stopped: string[];
let clock = 1_000_000;

const manifest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  manifestVersion: 1,
  id: 'acme.sync',
  displayName: 'Acme Sync',
  version: '1.0.0',
  description: 'Syncs.',
  engines: { synqroy: '^1.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: {
    required: ['items.read.basic'],
    optional: ['items.create', 'items.update', 'network'],
  },
  network: { origins: ['https://api.acme.com'] },
  privacy: {
    transmits: [
      { origin: 'https://api.acme.com', purpose: 'sync', dataCategories: ['item.title'] },
    ],
  },
  contributes: {
    mount: { displayName: 'Acme' },
    commands: [{ id: 'acme.sync.now', title: 'Sync now' }],
  },
  ...over,
});
const zip = (m = manifest()) =>
  makeZip([
    { name: 'manifest.json', data: JSON.stringify(m) },
    { name: 'dist/extension.js', data: 'export {}' },
  ]);
const must = <T>(r: { ok: true; value: T } | { ok: false; error: { message: string } }): T => {
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'synqroy-mgr-'));
  stopped = [];
  svc = new DataService({
    dir: join(dir, 'data'),
    appVersion: '1.0.0',
    platform: 't',
    systemZone: 'UTC',
    ids: createSequentialIdGenerator(),
  });
  const sup = {
    stop: (id: string) => {
      stopped.push(id);
    },
    stateOf: () => undefined,
  } as unknown as HostSupervisor;
  mgr = new ExtensionManager({
    root: join(dir, 'extensions'),
    appVersion: '1.0.0',
    supervisor: sup,
    forgetRouter: () => undefined,
    clock: () => clock,
    onChanged: () => undefined,
    admin: (op, args) =>
      Promise.resolve(
        (() => {
          const r = adminOp(svc, op, args);
          return r.ok ? ok(r.value) : err({ message: r.error.message });
        })(),
      ),
  });
});
afterEach(() => {
  svc.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* WAL on Windows */
  }
});

const approval = (caps: string[], origins = ['https://api.acme.com']) => ({
  capabilities: caps as never,
  origins,
  manageOwnItems: true,
});
async function installV1(caps = ['items.read.basic', 'items.create']) {
  const p = must(await mgr.stage({ kind: 'zip', data: zip() }));
  return must(await mgr.install(p.token, approval(caps)));
}

describe('ExtensionManager', () => {
  it('stages a package for consent without writing anything', async () => {
    const p = must(await mgr.stage({ kind: 'zip', data: zip() }));
    expect(p).toMatchObject({
      id: 'acme.sync',
      required: ['items.read.basic'],
      installedVersion: null,
      escalation: null,
    });
    expect(p.disclosures[0]?.origin).toBe('https://api.acme.com');
    expect(existsSync(join(dir, 'extensions'))).toBe(false);
    expect(mgr.list()).toEqual([]);
  });

  it('installs with the approved subset only, creates its mount directory and grants', async () => {
    const info = await installV1(['items.read.basic', 'items.create']);
    expect(info.approved).toEqual(['items.read.basic', 'items.create']);
    expect(info.mountDirectoryId).not.toBeNull();
    expect(mgr.state('acme.sync')?.approved.has('items.update')).toBe(false);
    const dirs = must(svc.directoriesList({}));
    expect(dirs.some((d) => d.name === 'Acme')).toBe(true);
    const created = svc.ext.call('acme.sync', 'items.create', {
      title: 't',
      temporal: { shape: 'moment', at: '2026-12-10T10:00:00Z', zone: 'UTC' },
    });
    expect(created.ok).toBe(true);
    expect(svc.ext.call('acme.sync', 'items.update', { id: 'x', patch: { title: 'n' } }).ok).toBe(
      false,
    );
  });

  it('refuses approvals that miss required capabilities or exceed the manifest', async () => {
    const p = must(await mgr.stage({ kind: 'zip', data: zip() }));
    expect((await mgr.install(p.token, approval(['items.create']))).ok).toBe(false);
    expect((await mgr.install(p.token, approval(['items.read.basic', 'items.delete']))).ok).toBe(
      false,
    );
    expect(
      (await mgr.install(p.token, approval(['items.read.basic'], ['https://evil.com']))).ok,
    ).toBe(false);
    expect(mgr.list()).toEqual([]);
  });

  it('install tokens are single-use and unguessable', async () => {
    const p = must(await mgr.stage({ kind: 'zip', data: zip() }));
    expect((await mgr.install('A'.repeat(24), approval(['items.read.basic']))).ok).toBe(false);
    must(await mgr.install(p.token, approval(['items.read.basic'])));
    expect((await mgr.install(p.token, approval(['items.read.basic']))).ok).toBe(false);
    const q = must(await mgr.stage({ kind: 'zip', data: zip() }));
    clock += 11 * 60_000;
    expect((await mgr.install(q.token, approval(['items.read.basic']))).ok).toBe(false);
  });

  it('an update that asks for more is staged as an escalation and never inherits the new rights silently', async () => {
    await installV1(['items.read.basic']);
    const m2 = manifest({
      version: '1.1.0',
      capabilities: {
        required: ['items.read.basic'],
        optional: ['items.create', 'items.update', 'network'],
      },
      network: { origins: ['https://api.acme.com', 'https://x.acme.com'] },
      privacy: {
        transmits: [
          { origin: 'https://api.acme.com', purpose: 's', dataCategories: ['item.title'] },
          { origin: 'https://x.acme.com', purpose: 's', dataCategories: ['item.title'] },
        ],
      },
    });
    const p = must(await mgr.stage({ kind: 'zip', data: zip(m2) }));
    expect(p.installedVersion).toBe('1.0.0');
    expect([...(p.escalation?.capabilities ?? [])].sort()).toEqual([
      'items.create',
      'items.update',
      'network',
    ]);
    expect(p.escalation?.origins).toEqual(['https://x.acme.com']);
    // the user approves only what they were shown as already granted
    const info = must(await mgr.install(p.token, approval(['items.read.basic'])));
    expect(info.version).toBe('1.1.0');
    expect(info.approved).toEqual(['items.read.basic']);
    expect(info.approvedOrigins).toEqual(['https://api.acme.com']);
  });

  it('keeps one previous version and can roll back without gaining permissions', async () => {
    await installV1(['items.read.basic', 'items.create']);
    const m2 = manifest({ version: '1.1.0' });
    const p = must(await mgr.stage({ kind: 'zip', data: zip(m2) }));
    must(
      await mgr.install(p.token, approval(['items.read.basic', 'items.create', 'items.update'])),
    );
    expect(readdirSync(join(dir, 'extensions', 'acme.sync')).sort()).toEqual(['1.0.0', '1.1.0']);
    const back = must(await mgr.rollback('acme.sync'));
    expect(back.version).toBe('1.0.0');
    expect(mgr.list()[0]?.version).toBe('1.0.0');
  });

  it('G7: disabling takes effect in the registry before anything is awaited, and stops the host', async () => {
    await installV1();
    const p = mgr.setEnabled('acme.sync', false);
    expect(mgr.state('acme.sync')?.status).toBe('disabled'); // synchronous
    expect(mgr.isRunnable('acme.sync')).toBe(false);
    await p;
    expect(stopped).toContain('acme.sync');
    expect(svc.ext.call('acme.sync', 'items.query', {}).ok).toBe(false);
    must(await mgr.setEnabled('acme.sync', true));
    expect(mgr.isRunnable('acme.sync')).toBe(true);
  });

  it('changing approvals stops the host and applies at once', async () => {
    await installV1(['items.read.basic', 'items.create']);
    must(await mgr.setApproval('acme.sync', approval(['items.read.basic'])));
    expect(mgr.state('acme.sync')?.approved.has('items.create')).toBe(false);
    expect(
      svc.ext.call('acme.sync', 'items.create', {
        title: 't',
        temporal: { shape: 'moment', at: '2026-12-10T10:00:00Z', zone: 'UTC' },
      }).ok,
    ).toBe(false);
    expect((await mgr.setApproval('acme.sync', approval(['items.create']))).ok).toBe(false);
  });

  it('uninstall removes files, storage, grants and the installation; user items stay', async () => {
    await installV1(['items.read.basic', 'items.create', 'network']);
    const made = svc.ext.call('acme.sync', 'items.create', {
      title: 'mine',
      managed: true,
      temporal: { shape: 'moment', at: '2026-12-10T10:00:00Z', zone: 'UTC' },
    });
    expect(made.ok).toBe(true);
    const r = must(await mgr.uninstall('acme.sync', false));
    expect(r.removedItems).toBe(0);
    expect(mgr.list()).toEqual([]);
    expect(existsSync(join(dir, 'extensions', 'acme.sync'))).toBe(false);
    expect(svc.db.all('SELECT id FROM grants').length).toBe(0);
    expect(svc.db.all('SELECT id FROM items').length).toBe(1);
    expect((await mgr.uninstall('acme.sync', false)).ok).toBe(false);
  });

  it('delete-items uninstall soft-deletes what the extension created', async () => {
    await installV1(['items.read.basic', 'items.create']);
    svc.ext.call('acme.sync', 'items.create', {
      title: 'x',
      temporal: { shape: 'moment', at: '2026-12-10T10:00:00Z', zone: 'UTC' },
    });
    const r = must(await mgr.uninstall('acme.sync', true));
    expect(r.removedItems).toBe(1);
  });

  it('reinstalling reuses the mount directory instead of creating Acme 2', async () => {
    const a = await installV1();
    const p = must(await mgr.stage({ kind: 'zip', data: zip(manifest({ version: '1.0.1' })) }));
    const b = must(await mgr.install(p.token, approval(['items.read.basic', 'items.create'])));
    expect(b.mountDirectoryId).toBe(a.mountDirectoryId);
    expect(must(svc.directoriesList({})).filter((d) => d.name.startsWith('Acme')).length).toBe(1);
  });

  it('serves package files only for installed, runnable ids', async () => {
    await installV1();
    expect(mgr.resolver('acme.sync')?.dir).toContain(join('acme.sync', '1.0.0'));
    expect(mgr.resolver('nope.nope')).toBeUndefined();
  });
});
