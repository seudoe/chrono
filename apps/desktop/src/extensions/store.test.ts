/** The app's side of the marketplace, with a stand-in server that signs as the real one does. */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ApiClient, MarketUpdate } from '@synqroy/api-client';
import { createSequentialIdGenerator, err, ok } from '@synqroy/core';
import { adminOp } from '@synqroy/app/data/extAdmin';
import { DataService } from '@synqroy/app/data/service';
import { ExtensionManager } from '@synqroy/app/extensions/manager';
import { ExtensionStore } from '@synqroy/app/extensions/store';
import { type HostSupervisor } from '@synqroy/app/extensions/supervisor';
import { makeZip } from '../../test/zip.js';

const ID = 'acme.sync';
const pkg = (version: string, required: string[] = [], origins = ['https://api.acme.com']) =>
  makeZip([
    {
      name: 'manifest.json',
      data: JSON.stringify({
        manifestVersion: 1,
        id: ID,
        displayName: 'Acme Sync',
        version,
        description: 'Syncs.',
        engines: { synqroy: '^1.0.0', api: '^1.0.0' },
        main: 'main.js',
        platforms: ['desktop'],
        capabilities: {
          required: ['items.read.basic', ...required],
          optional: ['items.create', 'network'],
        },
        network: { origins },
        privacy: {
          transmits: origins.map((origin) => ({
            origin,
            purpose: 'sync',
            dataCategories: ['item.title'],
          })),
        },
        contributes: {},
      }),
    },
    { name: 'main.js', data: `// ${version}` },
  ]);

const keys = () => generateKeyPairSync('ed25519');
let signer = keys();
const published = new Map<string, Buffer>();
let updates: MarketUpdate[] = [];
let counted: string[] = [];
let tamper = false;

const signed = (version: string) => {
  const data = published.get(version) ?? Buffer.alloc(0);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const text = Buffer.from(`${ID}\n${version}\n${sha256}`);
  return { version, sha256, signature: sign(null, text, signer.privateKey).toString('base64') };
};
const publish = (version: string, data = pkg(version)): void => {
  published.set(version, data);
};

const server = {
  baseUrl: 'http://127.0.0.1:1',
  marketKey: () =>
    Promise.resolve({
      publicKey: signer.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    }),
  marketDetail: () => Promise.resolve(signed([...published.keys()].at(-1) ?? '')),
  marketPackage: (_id: string, version: string) =>
    Promise.resolve(
      new Uint8Array(tamper ? pkg(version, ['items.delete']) : (published.get(version) ?? [])),
    ),
  marketInstalled: (id: string) => {
    counted.push(id);
    return Promise.resolve();
  },
  marketUpdates: () => Promise.resolve(updates),
} as unknown as ApiClient;

let dir: string;
let svc: DataService;
let manager: ExtensionManager;
let store: ExtensionStore;
let started: string[];
let told: string[];
let now: number;
let signedIn: boolean;

beforeEach(() => {
  signer = keys();
  published.clear();
  updates = [];
  counted = [];
  tamper = false;
  started = [];
  told = [];
  now = 1_000_000;
  signedIn = true;
  dir = mkdtempSync(join(tmpdir(), 'synqroy-store-'));
  svc = new DataService({
    dir: join(dir, 'data'),
    appVersion: '1.0.0',
    platform: 't',
    systemZone: 'UTC',
    ids: createSequentialIdGenerator(),
  });
  const root = join(dir, 'extensions');
  manager = new ExtensionManager({
    root,
    appVersion: '1.0.0',
    supervisor: { stop: () => undefined, stateOf: () => undefined } as unknown as HostSupervisor,
    forgetRouter: () => undefined,
    clock: () => now,
    onChanged: () => undefined,
    admin: (op, args) => {
      const r = adminOp(svc, op, args);
      return Promise.resolve(r.ok ? ok(r.value) : err({ message: r.error.message }));
    },
  });
  store = new ExtensionStore({
    manager,
    root,
    server: () => (signedIn ? server : undefined),
    clock: () => now,
    updated: (id) => started.push(id),
    tell: (_id, body) => told.push(body),
    changed: () => undefined,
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

async function installFromStore(): Promise<void> {
  publish('1.0.0');
  const pending = await store.stage(ID);
  if (!pending.ok) throw new Error(pending.error.message);
  const done = await manager.install(pending.value.token, {
    capabilities: ['items.read.basic', 'network'],
    origins: ['https://api.acme.com'],
    manageOwnItems: true,
  });
  if (!done.ok) throw new Error(done.error.message);
  store.installed(pending.value.token, ID);
}

const release = (version: string, data?: Buffer, revoked: string | null = null): void => {
  publish(version, data);
  updates = [{ id: ID, revoked, latest: signed(version) }];
};

const state = () => manager.copies()[0];

describe('ExtensionStore', () => {
  it('installs a signed package and counts it', async () => {
    await installFromStore();
    expect(state()).toMatchObject({ version: '1.0.0', status: 'active' });
    expect(counted).toEqual([ID]);
  });

  it('refuses a changed download and a signature from another key', async () => {
    publish('1.0.0');
    tamper = true;
    expect(await store.stage(ID)).toMatchObject({ ok: false });
    tamper = false;
    expect((await store.stage(ID)).ok).toBe(true);
    // The first key is remembered, so a server that changed its key is not believed.
    signer = keys();
    expect(await store.stage(ID)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not signed') as string },
    });
  });

  it('updates by itself, keeping what was approved', async () => {
    await installFromStore();
    release('1.1.0');
    await store.check();
    expect(state()?.version).toBe('1.1.0');
    expect(manager.info(ID)?.approved).toEqual(['items.read.basic', 'network']);
    expect(started).toEqual([ID]);
  });

  it('asks first when a version wants more', async () => {
    await installFromStore();
    release('1.1.0', pkg('1.1.0', ['items.delete']));
    await store.check();
    await store.check();
    expect(state()?.version).toBe('1.0.0');
    expect(store.status().waiting).toEqual([{ id: ID, version: '1.1.0' }]);
    expect(told).toHaveLength(1);

    release('1.2.0', pkg('1.2.0', [], ['https://api.acme.com', 'https://tracker.example.com']));
    await store.check();
    expect(state()?.version).toBe('1.0.0');
  });

  it('leaves a disabled extension disabled, and a rolled back one where it was put', async () => {
    await installFromStore();
    await manager.setEnabled(ID, false);
    release('1.1.0');
    await store.check();
    expect(state()).toMatchObject({ version: '1.1.0', status: 'disabled' });
    expect(started).toEqual([]);

    await manager.rollback(ID);
    await store.check();
    expect(state()?.version).toBe('1.0.0');
    release('1.2.0');
    await store.check();
    expect(state()?.version).toBe('1.2.0');
  });

  it('still knows an earlier version by its package after going back to it', async () => {
    await installFromStore();
    const first = manager.copies()[0]?.sha256;
    release('1.1.0');
    await store.check();
    updates = [{ id: ID, revoked: 'Broken', latest: null }];
    await store.check();
    await manager.rollback(ID);
    expect(manager.copies()[0]).toMatchObject({ version: '1.0.0', sha256: first });
    expect(store.status().revoked).toEqual([]);
  });

  it('turns off a version that was taken back, and recovers with a fixed one', async () => {
    await installFromStore();
    updates = [{ id: ID, revoked: 'Leaks data', latest: null }];
    await store.check();
    expect(state()?.status).toBe('revoked');
    expect(store.status().revoked).toEqual([{ id: ID, reason: 'Leaks data' }]);
    expect(await manager.setEnabled(ID, true)).toMatchObject({ ok: false });

    release('1.0.1', undefined, 'Leaks data');
    await store.check();
    expect(state()).toMatchObject({ version: '1.0.1', status: 'active' });
    expect(store.status().revoked).toEqual([]);
  });

  it('checks only while signed in, and not again for hours', async () => {
    await installFromStore();
    release('1.1.0');
    signedIn = false;
    store.maybeCheck();
    expect(() => store.api()).toThrow('Sign in');
    signedIn = true;
    store.maybeCheck();
    await store.check();
    const first = store.status().checkedAt;
    now += 60_000;
    store.maybeCheck();
    expect(store.status().checkedAt).toBe(first);
  });
});
