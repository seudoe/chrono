import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { main, type Io } from './main.js';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function rig(files: Record<string, string> = {}, installs = true) {
  const cwd = mkdtempSync(join(tmpdir(), 'kalends-pkg-'));
  made.push(cwd);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), text);
  const said = { out: '', err: '', installed: [] as string[] };
  const io: Io = {
    cwd,
    env: {},
    stdout: { write: (t) => void (said.out += t) },
    stderr: { write: (t) => void (said.err += t) },
    install: (folder) => {
      said.installed.push(folder);
      return installs;
    },
  };
  const run = (...argv: string[]) => main(argv, io, '9.9.9');
  return { cwd, said, run };
}
const create = ['create-extension', '--name', 'my-thing', '--yes'];

describe('the kalends command', () => {
  it('says its version and lists its commands', async () => {
    const r = rig();
    expect(await r.run('--version')).toBe(0);
    expect(r.said.out).toBe('9.9.9\n');
    expect(await r.run()).toBe(0);
    expect(r.said.out).toContain('create-extension');
  });

  it('hands other commands to the CLI', async () => {
    const r = rig();
    expect(await r.run('nonsense')).toBe(1);
    expect(r.said.err).toContain('Unknown command');
  });

  it('makes an extension in the folder it is run in, and installs', async () => {
    const r = rig();
    expect(await r.run(...create)).toBe(0);
    expect(existsSync(join(r.cwd, 'manifest.json'))).toBe(true);
    expect(r.said.installed).toEqual([r.cwd]);
    expect(r.said.out).toContain('npx kalends dev');
  });

  it('adds to the package.json that npm install left, keeping what is in it', async () => {
    const r = rig({
      'package.json': JSON.stringify({
        dependencies: { kalends: '^0.1.7' },
        scripts: { test: 'echo "Error: no test specified" && exit 1', hi: 'echo hi' },
      }),
      'README.md': 'mine',
    });
    expect(await r.run(...create)).toBe(0);
    const pkg = JSON.parse(readFileSync(join(r.cwd, 'package.json'), 'utf8')) as {
      type: string;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.type).toBe('module');
    expect(pkg.dependencies.kalends).toBe('^0.1.7');
    expect(pkg.devDependencies.kalends).toBeUndefined();
    expect(pkg.scripts.hi).toBe('echo hi');
    expect(pkg.scripts.test).toBe('kalends test --unit');
    expect(readFileSync(join(r.cwd, 'README.md'), 'utf8')).toBe('mine');
  });

  it('changes nothing when a file would be replaced', async () => {
    const r = rig({ 'manifest.json': '{}' });
    expect(await r.run(...create)).toBe(2);
    expect(r.said.err).toContain('manifest.json');
    expect(existsSync(join(r.cwd, 'package.json'))).toBe(false);
  });

  it('refuses a package.json it cannot read', async () => {
    const r = rig({ 'package.json': '{ nope' });
    expect(await r.run(...create)).toBe(2);
    expect(r.said.err).toContain('not valid JSON');
  });

  it('says to run npm install when it was skipped or failed', async () => {
    const skipped = rig();
    expect(await skipped.run(...create, '--no-install')).toBe(0);
    expect(skipped.said.installed).toEqual([]);
    expect(skipped.said.out).toContain('npm install');
    const failed = rig({}, false);
    expect(await failed.run(...create)).toBe(0);
    expect(failed.said.err).toContain('did not finish');
  });

  it('has help of its own for create-extension', async () => {
    const r = rig();
    expect(await r.run('create-extension', '--help')).toBe(0);
    expect(r.said.out).toContain('npx kalends create-extension');
  });
});
