/**
 * The build (prompt 07 §4): one ES module for the logic, with a generated wrapper that starts the
 * SDK runtime, and a Vite build for the views.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import type * as Vite from 'vite';
import { CliError } from './output.js';
import type { Project } from './project.js';
import { VERSION } from './version.js';

const BUILTINS = new Set(builtinModules);
const isBuiltin = (path: string): boolean =>
  path.startsWith('node:') || BUILTINS.has(path.split('/')[0] ?? path);

const slash = (p: string): string => p.replaceAll('\\', '/');

/** `a/node_modules/some-lib/x.js` → `some-lib`; project files stay as paths. */
export function shortName(path: string): string {
  const at = path.lastIndexOf('node_modules/');
  if (at < 0) return path;
  const parts = path.slice(at + 'node_modules/'.length).split('/');
  return parts[0]?.startsWith('@') === true ? `${parts[0]}/${parts[1] ?? ''}` : (parts[0] ?? path);
}

/** Fails on any Node built-in, saying which of your imports pulled it in. */
function nodeGuard(root: string): esbuild.Plugin {
  return {
    name: 'chrono-node-guard',
    setup(build) {
      const parents = new Map<string, string>();
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData === 'synqroy-guard') return undefined;
        if (isBuiltin(args.path)) {
          const chain = [args.path];
          let at: string | undefined = args.importer;
          const seen = new Set<string>();
          while (at !== undefined && at !== '' && !seen.has(at)) {
            seen.add(at);
            const name = shortName(slash(relative(root, at)));
            if (name !== chain[0]) chain.unshift(name);
            at = parents.get(at);
          }
          return {
            errors: [
              {
                text: `"${args.path}" is a Node.js module, and extensions have no Node.js. Pulled in by: ${chain.join(' → ')}`,
                notes: [{ text: 'Use ctx.api instead, or a library that works in a browser.' }],
              },
            ],
          };
        }
        const resolved = await build.resolve(args.path, {
          importer: args.importer,
          resolveDir: args.resolveDir,
          kind: args.kind,
          pluginData: 'synqroy-guard',
        });
        if (resolved.errors.length > 0 && args.path.endsWith('/sdk/runtime')) {
          return { errors: [{ text: 'The SDK is not installed. Run: npm install synqroy' }] };
        }
        if (resolved.errors.length === 0 && args.importer !== '') {
          if (!parents.has(resolved.path)) parents.set(resolved.path, args.importer);
        }
        return resolved;
      });
    },
  };
}

/** The SDK comes inside the `synqroy` package; `@synqroy/sdk` on its own works too. */
function runtimeFor(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'node_modules', 'synqroy', 'package.json'))) {
      return 'synqroy/sdk/runtime';
    }
    if (dirname(dir) === dir) return '@synqroy/sdk/runtime';
  }
}

const WRAPPER = (entry: string, runtime: string): string =>
  `import * as extension from ${JSON.stringify(entry)};
import { runExtension } from '${runtime}';
runExtension(extension);
`;

export interface BundleOptions {
  readonly production: boolean;
  readonly plugins?: esbuild.Plugin[];
  /** Keep the result in memory (for `validate`). */
  readonly write?: boolean;
}

export function bundleOptions(project: Project, opts: BundleOptions): esbuild.BuildOptions {
  const { config, root } = project;
  return {
    absWorkingDir: root,
    stdin: {
      contents: WRAPPER(`./${slash(relative(root, project.entry))}`, runtimeFor(root)),
      resolveDir: root,
      sourcefile: 'synqroy-entry.js',
      loader: 'js',
    },
    outfile: join(project.outDir, 'extension.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: config.target,
    conditions: ['worker', 'browser'],
    splitting: false,
    minify: opts.production,
    // Names stay readable in minified stack traces.
    keepNames: true,
    sourcemap: opts.production ? 'external' : 'inline',
    sourcesContent: true,
    metafile: true,
    define: config.define,
    external: config.external,
    legalComments: 'none',
    logLevel: 'silent',
    write: opts.write ?? true,
    plugins: [nodeGuard(root), ...(opts.plugins ?? [])],
  };
}

export function describeErrors(error: unknown): string {
  const errors = (error as { errors?: esbuild.Message[] }).errors;
  if (errors === undefined) return error instanceof Error ? error.message : String(error);
  return errors
    .map((e) => {
      const at = e.location;
      const where = at === null ? '' : `${at.file}:${String(at.line)}:${String(at.column + 1)} `;
      return `${where}${e.text}`;
    })
    .join('\n');
}

/** Vite from the project's own `node_modules`, so views use the version you installed. */
async function loadVite(project: Project): Promise<typeof Vite> {
  try {
    const path = createRequire(join(project.root, 'package.json')).resolve('vite');
    return (await import(pathToFileURL(path).href)) as typeof Vite;
  } catch {
    throw new CliError('This extension has views, which need Vite. Run: npm install -D vite');
  }
}

export async function buildViews(
  project: Project,
  opts: { production: boolean; watch?: boolean },
): Promise<unknown> {
  if (project.ui === undefined) return undefined;
  const vite = await loadVite(project);
  return vite.build({
    root: project.ui,
    // Relative addresses: views are served from the extension's own origin.
    base: './',
    logLevel: 'warn',
    mode: opts.production ? 'production' : 'development',
    build: {
      outDir: join(project.outDir, 'ui'),
      emptyOutDir: true,
      sourcemap: !opts.production,
      minify: opts.production,
      // The polyfill is an inline script, which the app's content rules refuse.
      modulePreload: { polyfill: false },
      assetsInlineLimit: 0,
      target: project.config.target,
      ...(opts.watch === true ? { watch: {} } : {}),
    },
  });
}

export function filesIn(dir: string, prefix = ''): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .flatMap((e) =>
      e.isDirectory() ? filesIn(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
    )
    .sort();
}

const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

/** `dist/build.json`: what was built, with a hash per file. */
export function writeBuildInfo(project: Project): void {
  const hashes = Object.fromEntries(
    filesIn(project.outDir)
      .filter((f) => f !== 'build.json' && f !== '.build-id')
      .map((f) => [f, sha256(readFileSync(join(project.outDir, f)))]),
  );
  writeFileSync(
    join(project.outDir, 'build.json'),
    `${JSON.stringify({ cli: VERSION, target: project.config.target, files: hashes }, null, 2)}\n`,
  );
}

/** The app watches this file and reloads the extension when it changes. */
export function writeBuildId(project: Project, id: string): void {
  mkdirSync(project.outDir, { recursive: true });
  writeFileSync(join(project.outDir, '.build-id'), `${id}\n`);
}

export interface BuildResult {
  readonly metafile: esbuild.Metafile;
}

export async function build(project: Project, opts: { production: boolean }): Promise<BuildResult> {
  rmSync(project.outDir, { recursive: true, force: true });
  let result: esbuild.BuildResult;
  try {
    result = await esbuild.build(bundleOptions(project, opts));
  } catch (e) {
    throw new CliError(`The build failed:\n${describeErrors(e)}`);
  }
  try {
    await buildViews(project, opts);
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw new CliError(`The view build failed:\n${(e as Error).message}`);
  }
  writeBuildInfo(project);
  return { metafile: result.metafile ?? { inputs: {}, outputs: {} } };
}

export interface Watcher {
  dispose(): Promise<void>;
}

/** Rebuilds on every change. The two marker lines are what VS Code's task waits for. */
export async function watch(project: Project, report: (text: string) => void): Promise<Watcher> {
  let builds = 0;
  const announce: esbuild.Plugin = {
    name: 'synqroy-announce',
    setup(b) {
      b.onStart(() => {
        report('[synqroy] build started');
      });
      b.onEnd((result) => {
        for (const e of result.errors) {
          const at = e.location;
          report(
            at === null
              ? `error: ${e.text}`
              : `${at.file}:${String(at.line)}:${String(at.column + 1)}: error: ${e.text}`,
          );
        }
        if (result.errors.length === 0)
          writeBuildId(project, `${String(Date.now())}-${String(++builds)}`);
        report(`[synqroy] build finished with ${String(result.errors.length)} errors`);
      });
    },
  };
  rmSync(project.outDir, { recursive: true, force: true });
  const context = await esbuild.context(
    bundleOptions(project, { production: false, plugins: [announce] }),
  );
  const views = (await buildViews(project, { production: false, watch: true })) as
    | { close?: () => Promise<void>; on?: (e: string, f: (ev: { code: string }) => void) => void }
    | undefined;
  views?.on?.('event', (event) => {
    if (event.code === 'END') writeBuildId(project, `${String(Date.now())}-ui`);
  });
  await context.watch();
  return {
    dispose: async () => {
      await context.dispose();
      await views?.close?.();
    },
  };
}
