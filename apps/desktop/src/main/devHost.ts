/**
 * Extension Development Host (prompt 07 §5): what the command line asks for. A development window
 * keeps all of its data apart from the everyday app, so both can be open at once.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface LaunchOptions {
  readonly developmentPaths: readonly string[];
  readonly profileName: string;
  /** Use a separate data folder (and so a separate single-instance lock). */
  readonly isolated: boolean;
  /** Test data for a profile that has none yet. */
  readonly seed: string | undefined;
  readonly cleanProfile: boolean;
  /** A package to offer for installation once the window is up. */
  readonly install: string | undefined;
}

export function launchOptions(args: readonly string[]): LaunchOptions {
  const flag = (name: string): string | undefined =>
    args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const developmentPaths = args
    .filter((a) => a.startsWith('--extensionDevelopmentPath='))
    .map((a) => resolve(a.slice('--extensionDevelopmentPath='.length)));
  const install = flag('install');
  const asked = flag('profile');
  const named = asked !== undefined && /^[\w-]{1,40}$/.test(asked) ? asked : undefined;
  // Development extensions never touch the everyday profile.
  const dev = developmentPaths.length > 0;
  const profileName = dev && named === 'default' ? 'dev' : (named ?? (dev ? 'dev' : 'default'));
  const isolated = dev || (install !== undefined && profileName !== 'default');
  const seed = flag('seed');
  return {
    developmentPaths,
    profileName,
    isolated,
    seed: isolated && seed !== undefined ? resolve(seed) : undefined,
    // Never offered for the everyday profile.
    cleanProfile: isolated && args.includes('--clean-profile'),
    install: install === undefined ? undefined : resolve(install),
  };
}

export const isolatedUserData = (userData: string, profile: string): string =>
  join(userData, 'dev-profiles', profile);

/** What the renderer is told through its address: it shows the banner or opens the installer. */
export function rendererQuery(o: LaunchOptions): string {
  const q = new URLSearchParams();
  if (o.developmentPaths.length > 0) q.set('devhost', o.profileName);
  if (o.install !== undefined) q.set('install', '1');
  const text = q.toString();
  return text === '' ? '' : `?${text}`;
}

/**
 * Whether a changed file should reload a development extension. With the CLI's build marker only a
 * finished build or the manifest counts; without it (plain folders) any file does.
 */
export function triggersReload(file: string, hasBuildMarker: boolean): boolean {
  const path = file.replaceAll('\\', '/');
  if (path.startsWith('node_modules/') || path.startsWith('.git/') || path.endsWith('.chx')) {
    return false;
  }
  return !hasBuildMarker || path === 'manifest.json' || path.endsWith('.build-id');
}

/**
 * What the last finished build and the manifest say. Windows also reports files that were only
 * read, so an unchanged stamp means there is nothing to reload. Undefined without a build marker.
 */
export function buildStamp(folder: string): string | undefined {
  try {
    const id = readFileSync(join(folder, 'dist', '.build-id'), 'utf8');
    return `${id}\n${readFileSync(join(folder, 'manifest.json'), 'utf8')}`;
  } catch {
    return undefined;
  }
}
