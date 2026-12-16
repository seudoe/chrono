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

/** Files a folder may already have: they are left exactly as they are. */
const KEPT = new Set(['README.md', 'LICENSE', 'CHANGELOG.md', '.gitignore']);

type Fields = Record<string, unknown>;
const record = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};

/**
 * The project's package.json added to one that is already there (`npm install kalends` makes
 * one). What the person has wins; only what is missing is filled in.
 */
export function mergePackageJson(existing: string, template: string): string {
  let mine: Fields;
  try {
    mine = record(JSON.parse(existing));
  } catch {
    throw new ScaffoldError('package.json is not valid JSON. Fix or delete it, then try again.');
  }
  const theirs = record(JSON.parse(template));
  const merged: Fields = { ...theirs, ...mine, type: 'module' };
  for (const key of ['scripts', 'dependencies', 'devDependencies', 'overrides']) {
    const both = { ...record(theirs[key]), ...record(mine[key]) };
    if (Object.keys(both).length > 0) merged[key] = both;
  }
  const scripts = record(merged.scripts);
  // What `npm init` writes, which only ever fails.
  if (String(scripts.test).includes('no test specified'))
    scripts.test = record(theirs.scripts).test;
  // Not listed twice: npm install put it under dependencies.
  const runtime = record(merged.dependencies);
  const dev = Object.entries(record(merged.devDependencies)).filter(([n]) => !(n in runtime));
  merged.devDependencies = Object.fromEntries(dev);
  return `${JSON.stringify(merged, null, 2)}\n`;
}

/** `here` adds the extension to a folder that may already hold other files. */
export function scaffold(
  folder: string,
  project: Project,
  year: number,
  options: { readonly here?: boolean } = {},
): string[] {
  checkName('publisher', project.publisher);
  checkName('name', project.name);
  const here = options.here === true;
  if (!here && existsSync(folder) && readdirSync(folder).length > 0) {
    throw new ScaffoldError(`${folder} is not empty. Choose a new folder.`);
  }
  const files = projectFiles(project, year);
  const written: [string, string | Buffer][] = [];
  const clashes: string[] = [];
  for (const [path, content] of Object.entries(files)) {
    const at = join(folder, path);
    if (!existsSync(at)) written.push([path, content]);
    else if (path === 'package.json') {
      written.push([path, mergePackageJson(readFileSync(at, 'utf8'), String(content))]);
    } else if (!KEPT.has(path)) clashes.push(path);
  }
  if (clashes.length > 0) {
    throw new ScaffoldError(
      `These files are already here and would be replaced:\n  ${clashes.join('\n  ')}\nNothing was changed. Run this in a new folder.`,
    );
  }
  for (const [path, content] of written) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return written.map(([path]) => path).sort();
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
  kalends: 'kalends/dist/bin.js',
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
    const found =
      name === 'kalends'
        ? join(repo, 'packages', 'kalends')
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
