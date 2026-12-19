/**
 * Finding the Synqroy app and starting it (prompt 07 §3.4).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { satisfies } from '@synqroy/protocol';
import { CliError } from './output.js';

export interface AppLocation {
  /** What to run: the installed app, or Electron for a development build. */
  readonly command: string;
  readonly baseArgs: readonly string[];
  readonly path: string;
  /** Unknown for an installed app. */
  readonly version: string | undefined;
  readonly kind: 'installed' | 'repository';
}

export interface LocateOptions {
  readonly flag?: string | undefined;
  readonly configured?: string | undefined;
  readonly env: NodeJS.ProcessEnv;
  readonly from: string;
  readonly platform?: NodeJS.Platform;
  readonly home?: string;
}

export function standardPaths(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
): string[] {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    return [
      join(local, 'Programs', 'Synqroy', 'Synqroy.exe'),
      join(env.ProgramFiles ?? 'C:\\Program Files', 'Synqroy', 'Synqroy.exe'),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Synqroy.app/Contents/MacOS/Synqroy',
      join(home, 'Applications/Synqroy.app/Contents/MacOS/Synqroy'),
    ];
  }
  return [
    join(home, '.local/bin/synqroy-app'),
    '/opt/Synqroy/synqroy',
    join(home, 'Applications/Synqroy.AppImage'),
  ];
}

/** A checkout of the desktop app (`apps/desktop`), run with its own Electron. */
function repository(dir: string): AppLocation | undefined {
  const pkgFile = join(dir, 'package.json');
  if (!existsSync(pkgFile)) return undefined;
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { name?: string; version?: string };
  if (pkg.name !== '@synqroy/desktop') return undefined;
  if (!existsSync(join(dir, 'dist', 'main', 'index.cjs'))) {
    throw new CliError(`The desktop app in ${dir} is not built. Run: pnpm build:app`);
  }
  let electron: string;
  try {
    electron = createRequire(pkgFile)('electron') as string;
  } catch {
    throw new CliError(`Electron is not installed for ${dir}. Run: pnpm install`);
  }
  return {
    command: electron,
    baseArgs: [dir],
    path: dir,
    version: pkg.version,
    kind: 'repository',
  };
}

function at(path: string): AppLocation | undefined {
  if (!existsSync(path)) return undefined;
  if (statSync(path).isDirectory()) {
    // A macOS bundle, or a desktop app checkout.
    const bundled = join(path, 'Contents', 'MacOS', 'Synqroy');
    if (existsSync(bundled)) return at(bundled);
    return repository(path);
  }
  return { command: path, baseArgs: [], path, version: undefined, kind: 'installed' };
}

export function locateApp(opts: LocateOptions): AppLocation {
  const asked = [opts.flag, opts.env.SYNQROY_APP_PATH, opts.configured].find(
    (p) => p !== undefined && p !== '',
  );
  if (asked !== undefined) {
    const found = at(resolve(opts.from, asked));
    if (found === undefined) throw new CliError(`There is no Synqroy app at ${asked}.`);
    return found;
  }
  for (const p of standardPaths(
    opts.platform ?? process.platform,
    opts.env,
    opts.home ?? homedir(),
  )) {
    const found = at(p);
    if (found !== undefined) return found;
  }
  let dir = resolve(opts.from);
  while (dir !== dirname(dir)) {
    const desktop = join(dir, 'apps', 'desktop');
    if (existsSync(desktop)) {
      const found = repository(desktop);
      if (found !== undefined) return found;
    }
    dir = dirname(dir);
  }
  throw new CliError(
    'Synqroy was not found. Install the app, or point to it with --app <path>, the SYNQROY_APP_PATH variable, or "appPath" in synqroy.config.json.',
  );
}

export function checkVersion(app: AppLocation, range: string): void {
  if (app.version !== undefined && !satisfies(app.version, range)) {
    throw new CliError(
      `Your manifest needs Synqroy ${range}, but ${app.path} is ${app.version}.\nUpdate the app, or change engines.synqroy in manifest.json.`,
    );
  }
}

export type Launch = (app: AppLocation, args: readonly string[]) => ChildProcess;

export const launch: Launch = (app, args) => {
  const env = { ...process.env };
  // Set by editors built on Electron; it would start the app as plain Node.
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(app.command, [...app.baseArgs, ...args], { stdio: 'inherit', env });
};
