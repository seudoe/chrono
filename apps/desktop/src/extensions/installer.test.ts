import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeZip } from '../../test/zip.js';
import {
  checkApproval,
  escalation,
  loadFolder,
  loadZip,
  pruneVersions,
  writePackage,
} from '@kalends/app/extensions/installer';

const manifest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  manifestVersion: 1,
  id: 'acme.sync',
  displayName: 'Acme Sync',
  version: '1.2.0',
  description: 'Syncs things.',
  engines: { kalends: '^1.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: { required: ['items.read.basic'], optional: ['items.create', 'network'] },
  network: { origins: ['https://api.acme.com'] },
  privacy: {
    transmits: [
      { origin: 'https://api.acme.com', purpose: 'sync', dataCategories: ['item.title'] },
    ],
  },
  ...over,
});
const files = (m: Record<string, unknown> = manifest()) => [
  { name: 'manifest.json', data: JSON.stringify(m) },
  { name: 'dist/extension.js', data: 'export {}' },
];
const opts = { dev: false, appVersion: '1.0.0' };
let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'kalends-inst-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});
const reason = (r: { ok: boolean; error?: { message: string } }): string =>
  r.ok ? 'OK' : (r.error?.message ?? '');

describe('package intake', () => {
  it('accepts a valid ZIP and reports its manifest', () => {
    const r = loadZip(makeZip(files()), opts);
    expect(r.ok && r.value.manifest.id).toBe('acme.sync');
    expect(r.ok && r.value.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects packages with a missing or broken manifest', () => {
    expect(reason(loadZip(makeZip([{ name: 'dist/extension.js', data: 'x' }]), opts))).toMatch(
      /no manifest/,
    );
    expect(reason(loadZip(makeZip([{ name: 'manifest.json', data: '{nope' }]), opts))).toMatch(
      /not valid JSON/,
    );
    expect(reason(loadZip(makeZip(files(manifest({ id: 'Bad Id' }))), opts))).toMatch(/not valid/);
    expect(reason(loadZip(makeZip(files(manifest({ extra: 1 }))), opts))).toMatch(/not valid/);
  });

  it('requires every file the manifest names', () => {
    expect(
      reason(loadZip(makeZip([{ name: 'manifest.json', data: JSON.stringify(manifest()) }]), opts)),
    ).toMatch(/dist\/extension\.js/);
    expect(reason(loadZip(makeZip(files(manifest({ ui: ['ui/a.html'] }))), opts))).toMatch(
      /ui\/a\.html/,
    );
  });

  it('checks API, app version and platform compatibility', () => {
    expect(
      reason(
        loadZip(makeZip(files(manifest({ engines: { kalends: '^1.0.0', api: '^2.0.0' } }))), opts),
      ),
    ).toMatch(/API/);
    expect(
      reason(
        loadZip(makeZip(files(manifest({ engines: { kalends: '^3.0.0', api: '^1.0.0' } }))), opts),
      ),
    ).toMatch(/Kalends/);
    expect(reason(loadZip(makeZip(files(manifest({ platforms: ['mobile'] }))), opts))).toMatch(
      /desktop/,
    );
  });

  it('G9: hostile archives are refused before anything is parsed as a package', () => {
    for (const evil of [
      [...files(), { name: '../evil.js', data: 'x' }],
      [...files(), { name: '/abs.js', data: 'x' }],
      [...files(), { name: 'C:\\x.js', data: 'x' }],
      [...files(), { name: 'link', data: 'target', mode: 0o120777 }],
      [...files(), { name: '__host/host.js', data: 'x' }],
    ]) {
      expect(loadZip(makeZip(evil), opts).ok).toBe(false);
    }
  });

  it('only development installs may list localhost origins', () => {
    const m = manifest({
      network: { origins: ['http://localhost:3000'] },
      privacy: {
        transmits: [{ origin: 'http://localhost:3000', purpose: 'dev', dataCategories: ['none'] }],
      },
    });
    expect(loadZip(makeZip(files(m)), opts).ok).toBe(false);
    const dev = loadZip(makeZip(files(m)), { ...opts, dev: true });
    expect(dev.ok ? 'OK' : dev.error.message).toBe('OK');
  });
});

describe('folder intake (development installs)', () => {
  const write = (dir: string): void => {
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest()));
    writeFileSync(join(dir, 'dist', 'extension.js'), 'export {}');
  };
  it('loads a folder and skips node_modules and .git', async () => {
    const d = join(tmp, 'ext');
    write(d);
    mkdirSync(join(d, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(d, 'node_modules', 'x', 'i.js'), '1');
    mkdirSync(join(d, '.git'));
    writeFileSync(join(d, '.git', 'HEAD'), 'x');
    const r = await loadFolder(d, { ...opts, dev: true });
    expect(r.ok && [...r.value.files.keys()].sort()).toEqual([
      'dist/extension.js',
      'manifest.json',
    ]);
  });
  it('refuses a symlink inside the folder', async () => {
    const d = join(tmp, 'ext');
    write(d);
    try {
      symlinkSync(join(tmp, 'secret.txt'), join(d, 'leak.txt'));
    } catch {
      return; /* no symlink right on this machine */
    }
    writeFileSync(join(tmp, 'secret.txt'), 's');
    expect(reason(await loadFolder(d, { ...opts, dev: true }))).toMatch(/link/);
  });
  it('refuses reserved and illegal names', async () => {
    const d = join(tmp, 'ext');
    write(d);
    mkdirSync(join(d, '__host'));
    writeFileSync(join(d, '__host', 'host.js'), 'x');
    expect((await loadFolder(d, { ...opts, dev: true })).ok).toBe(false);
  });
});

describe('consent', () => {
  const m = (cap: unknown, origins: string[]) => {
    const r = loadZip(
      makeZip(
        files(
          manifest({
            capabilities: cap,
            network: { origins },
            privacy: {
              transmits: origins.map((origin) => ({
                origin,
                purpose: 'sync',
                dataCategories: ['item.title'],
              })),
            },
          }),
        ),
      ),
      opts,
    );
    if (!r.ok) throw new Error(r.error.message);
    return r.value.manifest;
  };
  it('detects escalation in capabilities and origins, and ignores what was already approved', () => {
    const prev = {
      approved: ['items.read.basic', 'network'] as never,
      origins: ['https://api.acme.com'],
    };
    expect(
      escalation(
        m({ required: ['items.read.basic'], optional: ['network'] }, ['https://api.acme.com']),
        prev,
      ).escalates,
    ).toBe(false);
    const e = escalation(
      m({ required: ['items.read.basic'], optional: ['items.create', 'network'] }, [
        'https://api.acme.com',
        'https://x.acme.com',
      ]),
      prev,
    );
    expect(e).toMatchObject({
      escalates: true,
      newCapabilities: ['items.create'],
      newOrigins: ['https://x.acme.com'],
    });
    expect(
      escalation(m({ required: ['network'], optional: [] }, ['https://a.cdn.acme.com']), {
        approved: ['network'] as never,
        origins: ['https://*.cdn.acme.com'],
      }).escalates,
    ).toBe(false);
  });
  it('an approval must cover required capabilities and stay inside the manifest', () => {
    const mm = m({ required: ['items.read.basic'], optional: ['items.create', 'network'] }, [
      'https://api.acme.com',
    ]);
    expect(
      checkApproval(mm, {
        capabilities: ['items.read.basic'] as never,
        origins: [],
        manageOwnItems: true,
      }).ok,
    ).toBe(true);
    expect(
      checkApproval(mm, {
        capabilities: ['items.create'] as never,
        origins: [],
        manageOwnItems: true,
      }).ok,
    ).toBe(false);
    expect(
      checkApproval(mm, {
        capabilities: ['items.read.basic', 'items.delete'] as never,
        origins: [],
        manageOwnItems: true,
      }).ok,
    ).toBe(false);
    expect(
      checkApproval(mm, {
        capabilities: ['items.read.basic'] as never,
        origins: ['https://evil.com'],
        manageOwnItems: true,
      }).ok,
    ).toBe(false);
  });
});

describe('writing to disk', () => {
  it('writes atomically, replaces a version, and prunes old ones', async () => {
    const r = loadZip(makeZip(files()), opts);
    if (!r.ok) throw new Error('x');
    const dir = await writePackage(tmp, r.value);
    expect(readFileSync(join(dir, 'dist', 'extension.js'), 'utf8')).toBe('export {}');
    await writePackage(tmp, r.value);
    expect(readdirSync(join(tmp, 'acme.sync'))).toEqual(['1.2.0']);
    mkdirSync(join(tmp, 'acme.sync', '1.0.0'));
    mkdirSync(join(tmp, 'acme.sync', '0.9.0'));
    await pruneVersions(tmp, 'acme.sync', ['1.2.0', '1.0.0']);
    expect(readdirSync(join(tmp, 'acme.sync')).sort()).toEqual(['1.0.0', '1.2.0']);
    expect(existsSync(join(tmp, 'acme.sync', '0.9.0'))).toBe(false);
  });
});
