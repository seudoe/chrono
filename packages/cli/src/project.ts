/**
 * The extension project the CLI is working on: its `manifest.json` and `kalends.config.json`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateManifest, type Manifest, type ManifestIssue } from '@kalends/protocol';
import { z } from 'zod';
import { CliError } from './output.js';

export const ConfigSchema = z
  .object({
    $schema: z.string().optional(),
    /** The logic entry. Default: `src/extension.ts` or `src/extension.js`. */
    entry: z.string().optional(),
    /** Folder of the view sources (it holds the Vite config), or `false` for none. */
    ui: z.union([z.string(), z.literal(false)]).optional(),
    outDir: z.string().default('dist'),
    /** JavaScript level of the build: the Chromium of the oldest app you support. */
    target: z.string().default('chrome140'),
    define: z.record(z.string(), z.string()).default({}),
    external: z.array(z.string()).default([]),
    appPath: z.string().optional(),
    devProfile: z
      .string()
      .regex(/^[\w-]{1,40}$/, 'Letters, digits, "-" and "_"')
      .default('dev'),
    seed: z.string().default('test/fixtures/profile.json'),
    debugPort: z.number().int().min(1024).max(65535).default(9333),
  })
  .strict();
export type Config = z.output<typeof ConfigSchema>;

export interface Project {
  readonly root: string;
  readonly config: Config;
  readonly entry: string;
  /** Absolute folder of the view sources, if there are any. */
  readonly ui: string | undefined;
  readonly outDir: string;
}

export function readJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new CliError(`${path} cannot be read.`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (e) {
    throw new CliError(`${path} is not valid JSON: ${(e as Error).message}`);
  }
}

export function loadProject(cwd: string, env: NodeJS.ProcessEnv = {}): Project {
  const root = resolve(cwd);
  if (!existsSync(join(root, 'manifest.json'))) {
    throw new CliError(
      `There is no manifest.json in ${root}.\nRun this inside your extension's folder, or create one with: npx kalends create-extension`,
    );
  }
  const file = join(root, 'kalends.config.json');
  const parsed = ConfigSchema.safeParse(existsSync(file) ? readJson(file) : {});
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(top)'}: ${i.message}`);
    throw new CliError(`kalends.config.json is not valid:\n${lines.join('\n')}`);
  }
  const config = parsed.data;
  if (env.KALENDS_APP_PATH !== undefined) config.appPath = env.KALENDS_APP_PATH;
  if (env.KALENDS_DEV_PROFILE !== undefined) config.devProfile = env.KALENDS_DEV_PROFILE;

  const entry = (
    config.entry === undefined ? ['src/extension.ts', 'src/extension.js'] : [config.entry]
  )
    .map((p) => join(root, p))
    .find((p) => existsSync(p));
  if (entry === undefined) {
    throw new CliError(
      `No entry file. Create ${config.entry ?? 'src/extension.ts (or .js)'}, or set "entry" in kalends.config.json.`,
    );
  }
  const uiDir = config.ui === false ? undefined : join(root, config.ui ?? 'ui');
  const ui = uiDir !== undefined && existsSync(join(uiDir, 'index.html')) ? uiDir : undefined;
  if (typeof config.ui === 'string' && ui === undefined) {
    throw new CliError(`"ui" is "${config.ui}", but there is no index.html in it.`);
  }
  return { root, config, entry, ui, outDir: join(root, config.outDir) };
}

export interface LoadedManifest {
  readonly manifest: Manifest | undefined;
  readonly issues: readonly ManifestIssue[];
}

export function loadManifest(root: string, opts: { dev?: boolean } = {}): LoadedManifest {
  const result = validateManifest(readJson(join(root, 'manifest.json')), {
    dev: opts.dev ?? false,
  });
  return result.ok
    ? { manifest: result.value, issues: result.warnings }
    : { manifest: undefined, issues: result.issues };
}

export function requireManifest(root: string, opts: { dev?: boolean } = {}): Manifest {
  const { manifest, issues } = loadManifest(root, opts);
  if (manifest === undefined) {
    const lines = issues.map((i) => `  ${i.path}: ${i.message}`);
    throw new CliError(`manifest.json is not valid:\n${lines.join('\n')}`);
  }
  return manifest;
}
