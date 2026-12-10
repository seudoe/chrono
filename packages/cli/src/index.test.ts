import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PACKAGE_NAME, loadProject, main, pack, validate } from './index.js';
import { manifest, linkPackage, removeProjects, testProject } from './testProject.js';
import { VERSION } from './version.js';

afterAll(removeProjects);

async function run(
  cwd: string,
  ...argv: string[]
): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(argv, {
    cwd,
    env: {},
    stdout: { write: (t) => (out += t) },
    stderr: { write: (t) => (err += t) },
  });
  return { code, out, err };
}

const codes = async (files: Record<string, string>): Promise<string[]> => {
  const result = await validate(loadProject(testProject(files)));
  return [...new Set(result.diagnostics.map((d) => d.code))].sort();
};

describe(PACKAGE_NAME, () => {
  it('has the version of package.json', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it('explains itself and rejects mistakes', async () => {
    const cwd = testProject();
    expect((await run(cwd)).out).toContain('chrono <command>');
    expect((await run(cwd, 'validate', '--help')).out).toContain('--strict');
    expect((await run(cwd, '--version')).out.trim()).toBe(VERSION);
    expect((await run(cwd, 'nope')).code).toBe(1);
    expect((await run(cwd, 'build', '--nope')).err).toContain('Unknown option');
    expect((await run(cwd, 'dev', '--port')).err).toContain('needs a number');
    expect((await run(cwd, 'publish')).out).toContain("isn't available yet");
    expect((await run(join(cwd, 'src'), 'build')).err).toContain('no manifest.json');
  });

  it('builds one module that starts the runtime', async () => {
    const cwd = testProject();
    const result = await run(cwd, 'build');
    expect(result.err).toBe('');
    const code = readFileSync(join(cwd, 'dist', 'extension.js'), 'utf8');
    expect(code).not.toMatch(/^\s*import /m);
    expect(code).toContain('acme.demo.hello');
    expect(existsSync(join(cwd, 'dist', 'extension.js.map'))).toBe(true);
    expect(existsSync(join(cwd, 'dist', 'build.json'))).toBe(true);
  });

  it('accepts a clean project', async () => {
    const cwd = testProject();
    const result = await run(cwd, 'validate', '--strict', '--json');
    expect(JSON.parse(result.out)).toMatchObject({ ok: true, diagnostics: [] });
    expect(result.code).toBe(0);
  });

  it.each([
    ['node-builtin', "import { readFileSync } from 'node:fs';\nreadFileSync('x');"],
    ['dynamic-code', "eval('1');"],
    ['dynamic-code', "new Function('return 1')();"],
    ['dynamic-code', "setTimeout('x()', 1);"],
    ['raw-network', "fetch('/x');"],
    ['raw-network', "new WebSocket('wss://x');"],
    ['raw-network', "globalThis.fetch('/x');"],
    ['undeclared-origin', "export const url = 'https://api.example.com/x';\nconsole.log(url);"],
    ['secret', `console.log('ghp_${'a'.repeat(36)}');`],
  ])('reports %s', async (code, body) => {
    expect(
      await codes({ 'src/extension.js': `${body}\nexport function activate() {}\n` }),
    ).toContain(code);
  });

  it('refuses an extension API the app does not provide', async () => {
    const engines = { chrono: '*', api: '^9.0.0' };
    const result = await validate(
      loadProject(testProject({ 'manifest.json': JSON.stringify(manifest({ engines })) })),
    );
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    expect(errors.map((d) => d.message).join()).toContain('/engines/api');
  });

  it('compares the code with the manifest', async () => {
    const body = `export function activate(ctx) {
  ctx.api.commands.register('acme.demo.other', () => ctx.api.items.create({}));
}`;
    expect(await codes({ 'src/extension.js': body })).toEqual([
      'missing-capability',
      'undeclared-command',
      'unregistered-command',
    ]);
  });

  it('names the dependency that pulled Node in, and the file and line of a problem', async () => {
    const root = testProject({
      'node_modules/some-lib/package.json': '{"name":"some-lib","version":"1.0.0","main":"i.js"}',
      'node_modules/some-lib/i.js': "import 'fs';",
      'src/extension.js': "import 'some-lib';\nexport function activate() {}\n",
    });
    const [first] = (await validate(loadProject(root))).diagnostics;
    expect(first?.message).toContain('some-lib → fs');

    const other = testProject({
      'src/extension.js': "export function activate() {\n  eval('1');\n}\n",
    });
    const [found] = (await validate(loadProject(other))).diagnostics;
    expect(found).toMatchObject({ file: 'src/extension.js', line: 2 });
  });

  it('exits 1 for errors and 2 for strict warnings', async () => {
    const warn = testProject({
      'src/extension.js':
        "export const u = 'https://a.example.com';\nexport function activate(c) { c.log(u); }",
    });
    expect((await run(warn, 'validate')).code).toBe(0);
    expect((await run(warn, 'validate', '--strict')).code).toBe(2);
    const bad = testProject({ 'manifest.json': JSON.stringify(manifest({ version: 'x' })) });
    expect((await run(bad, 'validate')).code).toBe(1);
    expect((await run(bad, 'package')).err).toContain('not valid');
  });

  it('packages the same bytes every time, whatever the line endings', async () => {
    const cwd = testProject({ 'README.md': '# Demo\nText\n', 'assets/a.txt': 'a' });
    const first = await pack(loadProject(cwd));
    writeFileSync(join(cwd, 'README.md'), '# Demo\r\nText\r\n');
    const second = await pack(loadProject(cwd));
    expect(second.sha256).toBe(first.sha256);
    expect(first.file.endsWith('demo-1.2.0.chx')).toBe(true);
    expect(first.entries.map((e) => e.path)).toEqual(
      expect.arrayContaining(['manifest.json', 'dist/extension.js', 'README.md', 'assets/a.txt']),
    );
    expect(first.entries.map((e) => e.path)).not.toContain('src/extension.js');
  });

  it('builds views without inline scripts and packages them', async () => {
    const cwd = testProject({
      'manifest.json': JSON.stringify(
        manifest({
          ui: ['dist/ui/index.html'],
          capabilities: { required: ['commands', 'views.sidebar'] },
          contributes: {
            commands: [{ id: 'acme.demo.hello', title: 'Hello' }],
            activityBar: { id: 'demo', title: 'Demo' },
            views: [
              {
                id: 'acme.demo.panel',
                title: 'Panel',
                location: 'sidebar',
                entry: 'dist/ui/index.html',
              },
            ],
          },
        }),
      ),
      'ui/index.html': '<!doctype html><script type="module" src="./main.js"></script><p>Hi</p>',
      'ui/main.js': "document.title = 'view';",
    });
    linkPackage(cwd, 'vite');
    const result = await pack(loadProject(cwd));
    expect(result.entries.map((e) => e.path)).toContain('dist/ui/index.html');
    const html = readFileSync(join(cwd, 'dist', 'ui', 'index.html'), 'utf8');
    expect(html).toMatch(/src="\.\/assets\//);
    expect(html).not.toMatch(/<script(?![^>]*src=)/);
  });

  it('runs the unit tests of the project', async () => {
    const cwd = testProject({
      'test/unit/a.test.js': "import { it } from 'vitest';\nit('works', () => {});",
      'package.json': '{"type":"module"}',
    });
    linkPackage(cwd, 'vitest');
    const result = await run(cwd, 'test');
    expect(result.out).toContain('unit tests');
    expect(result.code).toBe(0);
  }, 60_000);
});
