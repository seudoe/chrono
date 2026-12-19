/**
 * Which server a new install talks to. A person can still type another one in Settings.
 * In order: `SYNQROY_SERVER`, the address packed into the installer (`SYNQROY_SERVER` at package
 * time), then the server on this computer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LOCAL_SERVER = 'http://127.0.0.1:8787';

/** The address in an app folder's package.json, if it is a web address. */
export function packedServer(appPath: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(join(appPath, 'package.json'), 'utf8')) as {
      synqroy?: { server?: unknown };
    };
    const value = pkg.synqroy?.server;
    if (typeof value !== 'string') return undefined;
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export const defaultServer = (env: NodeJS.ProcessEnv, appPath: string): string =>
  env.SYNQROY_SERVER ?? packedServer(appPath) ?? LOCAL_SERVER;
