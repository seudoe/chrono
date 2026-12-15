/** Temporary extension projects for the tests. Not shipped. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const packages = resolve(import.meta.dirname, '..', '..');

export const manifest = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  manifestVersion: 1,
  id: 'acme.demo',
  displayName: 'Demo',
  version: '1.2.0',
  description: 'A demo.',
  engines: { kalends: '>=0.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: { required: ['commands'] },
  contributes: { commands: [{ id: 'acme.demo.hello', title: 'Hello' }] },
  ...extra,
});

export const SOURCE = `export function activate(ctx) {
  ctx.subscriptions.push(
    ctx.api.commands.register('acme.demo.hello', () => ctx.api.window.showMessage('Hi')),
  );
}
`;

const made: string[] = [];
const links: string[] = [];

/** Uses this repository's copy of an installed package. */
export function linkPackage(root: string, name: string): void {
  const to = join(root, 'node_modules', name);
  symlinkSync(join(packages, 'cli', 'node_modules', name), to, 'junction');
  links.push(to);
}

export function testProject(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'kalends-cli-'));
  made.push(root);
  const all = {
    'manifest.json': JSON.stringify(manifest()),
    'src/extension.js': SOURCE,
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  mkdirSync(join(root, 'node_modules', '@kalends'), { recursive: true });
  const sdk = join(root, 'node_modules', '@kalends', 'sdk');
  symlinkSync(join(packages, 'sdk'), sdk, 'junction');
  links.push(sdk);
  return root;
}

export function removeProjects(): void {
  // The links first, so removing a folder never follows one into the repository.
  for (const link of links.splice(0)) {
    rmSync(link, { force: true, recursive: false });
  }
  for (const root of made.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
}
