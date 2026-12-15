/** Writes a new project, and optionally wires it to a local copy of the Kalends repository. */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { projectFiles, type Project } from './templates.js';

const NAME = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;

export class ScaffoldError extends Error {}

export function checkName(kind: 'name' | 'publisher', value: string): string {
  if (!NAME.test(value)) {
    throw new ScaffoldError(
      `"${value}" cannot be a ${kind}: use 3 to 40 lowercase letters, digits and dashes.`,
    );
  }
  return value;
}

export function scaffold(folder: string, project: Project, year: number): string[] {
  checkName('publisher', project.publisher);
  checkName('name', project.name);
  if (existsSync(folder) && readdirSync(folder).length > 0) {
    throw new ScaffoldError(`${folder} is not empty. Choose a new folder.`);
  }
  const files = projectFiles(project, year);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return Object.keys(files).sort();
}

/** Where in the repository each dependency can be borrowed from. */
const BORROW_FROM = [
  'packages/cli',
  // Playwright, for tests in the real app.
  'packages/test',
  'packages/eslint-plugin',
  'packages/config',
  'packages/ui-kit',
  'apps/desktop',
  '.',
];
const BINS: Record<string, string> = {
  kalends: '@kalends/cli/dist/bin.js',
  eslint: 'eslint/bin/eslint.js',
  vitest: 'vitest/vitest.mjs',
  tsc: 'typescript/bin/tsc',
};

/**
 * The Kalends packages are not published yet, so `npm install` cannot work. This links the
 * project's dependencies to a built checkout of the repository instead. Returns what it could
 * not find.
 */
export function linkRepository(folder: string, repository: string): string[] {
  const repo = resolve(repository);
  if (!existsSync(join(repo, 'packages', 'sdk', 'package.json'))) {
    throw new ScaffoldError(`${repo} is not a copy of the Kalends repository.`);
  }
  const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  const missing: string[] = [];
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const found = name.startsWith('@kalends/')
      ? join(repo, 'packages', name.slice('@kalends/'.length))
      : BORROW_FROM.map((from) => join(repo, from, 'node_modules', name)).find((p) =>
          existsSync(p),
        );
    if (found === undefined || !existsSync(found)) {
      missing.push(name);
      continue;
    }
    const to = join(folder, 'node_modules', name);
    mkdirSync(dirname(to), { recursive: true });
    if (!existsSync(to)) symlinkSync(found, to, 'junction');
  }
  const bin = join(folder, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  for (const [name, target] of Object.entries(BINS)) {
    if (!existsSync(join(folder, 'node_modules', target))) continue;
    writeFileSync(join(bin, name), `#!/bin/sh\nexec node "$(dirname "$0")/../${target}" "$@"\n`);
    chmodSync(join(bin, name), 0o755);
    writeFileSync(
      join(bin, `${name}.cmd`),
      `@node "%~dp0\\..\\${target.replaceAll('/', '\\')}" %*\r\n`,
    );
  }
  return missing;
}
