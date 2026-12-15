import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { validateManifest } from '@kalends/protocol';
import { afterAll, describe, expect, it } from 'vitest';
import { main, type Io } from './main.js';
import { linkRepository, scaffold } from './scaffold.js';
import { projectFiles, TEMPLATES, type Template } from './templates.js';

const root = mkdtempSync(join(tmpdir(), 'kalends-create-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function io(answers: string[] = []): Io & { out: string[] } {
  const out: string[] = [];
  const write = (t: string): void => {
    out.push(t);
  };
  return {
    out,
    cwd: root,
    stdout: { write },
    stderr: { write },
    ask: () => Promise.resolve(answers.shift() ?? ''),
  };
}

describe('templates', () => {
  const all = (Object.keys(TEMPLATES) as Template[]).flatMap((template) =>
    (['ts', 'js'] as const).map((language) => ({ template, language })),
  );

  it.each(all)('$template in $language has a manifest with no problems', (choice) => {
    const files = projectFiles({ publisher: 'acme', name: 'thing', ...choice }, 2026);
    const manifest = JSON.parse(String(files['manifest.json'])) as unknown;
    // Strict: a new project must not start out with warnings.
    const result = validateManifest(manifest, { strict: true });
    expect(result.ok ? result.warnings : result.issues).toEqual([]);
    expect(files[`src/extension.${choice.language}`]).toBeDefined();
    expect(files['.vscode/launch.json']).toBeDefined();
  });
});

describe('main', () => {
  it('asks for what it was not told', async () => {
    const run = io(['asked-one', 'acme', 'view', 'js']);
    expect(await main([], run)).toBe(0);
    const manifest = readFileSync(join(root, 'asked-one', 'manifest.json'), 'utf8');
    expect(manifest).toContain('acme.asked-one');
    expect(existsSync(join(root, 'asked-one', 'ui', 'main.jsx'))).toBe(true);
    expect(run.out.join('')).toContain('npm install');
  });

  it('takes the defaults with --yes', async () => {
    expect(await main(['quiet', '--yes'], io(['never']))).toBe(0);
    expect(existsSync(join(root, 'quiet', 'src', 'extension.ts'))).toBe(true);
  });

  it('refuses bad input without writing', async () => {
    writeFileSync(join(root, 'occupied'), '');
    for (const args of [
      ['Bad_Name', '--yes'],
      ['fine-name', '--template', 'nope', '--yes'],
      ['fine-name', '--language', 'py', '--yes'],
      ['fine-name', '--publisher', 'X', '--yes'],
      ['--wat'],
    ]) {
      expect(await main(args, io())).toBe(2);
    }
    expect(await main(['quiet', '--yes'], io())).toBe(2);
    expect(existsSync(join(root, 'fine-name'))).toBe(false);
  });

  it('prints help', async () => {
    const run = io();
    expect(await main(['--help'], run)).toBe(0);
    expect(run.out.join('')).toContain('--template');
  });

  it('links a local repository instead of installing', async () => {
    const run = io();
    const repo = resolve(import.meta.dirname, '..', '..', '..');
    expect(await main(['linked', '--yes', '--link', repo], run)).toBe(0);
    const modules = join(root, 'linked', 'node_modules');
    expect(existsSync(join(modules, '@kalends', 'sdk', 'package.json'))).toBe(true);
    expect(existsSync(join(modules, '.bin', 'kalends.cmd'))).toBe(true);
    // Remove the links before the folder, so cleaning up never follows one.
    for (const name of [
      '@kalends/sdk',
      '@kalends/cli',
      '@kalends/test',
      '@kalends/eslint-plugin',
    ]) {
      rmSync(join(modules, name), { force: true });
    }
    rmSync(modules, { recursive: true, force: true });
  });

  it('only links a real repository', () => {
    const folder = join(root, 'other');
    scaffold(
      folder,
      { publisher: 'acme', name: 'other', template: 'minimal', language: 'ts' },
      2026,
    );
    expect(() => linkRepository(folder, root)).toThrow('not a copy');
  });
});
