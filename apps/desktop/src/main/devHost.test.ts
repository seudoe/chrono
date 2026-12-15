import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildStamp,
  isolatedUserData,
  launchOptions,
  rendererQuery,
  triggersReload,
} from './devHost.js';

describe('development host launch options', () => {
  it('leaves a normal launch alone', () => {
    const o = launchOptions(['--hidden', '--clean-profile', '--seed=x.json']);
    expect(o).toMatchObject({
      profileName: 'default',
      isolated: false,
      cleanProfile: false,
      seed: undefined,
    });
    expect(rendererQuery(o)).toBe('');
  });

  it('keeps development extensions away from the everyday profile', () => {
    const o = launchOptions([
      '--extensionDevelopmentPath=ext',
      '--profile=default',
      '--seed=s.json',
    ]);
    expect(o).toMatchObject({ profileName: 'dev', isolated: true, seed: resolve('s.json') });
    expect(o.developmentPaths).toEqual([resolve('ext')]);
    expect(rendererQuery(o)).toBe('?devhost=dev');
    expect(isolatedUserData('data', 'dev')).toBe(join('data', 'dev-profiles', 'dev'));
  });

  it('offers a package for installation, in the profile asked for', () => {
    const o = launchOptions(['--install=a.chx', '--profile=try']);
    expect(o).toMatchObject({ isolated: true, profileName: 'try', install: resolve('a.chx') });
    expect(rendererQuery(o)).toBe('?install=1');
    expect(launchOptions(['--install=a.chx']).isolated).toBe(false);
  });

  it('ignores a profile name that is not a plain name', () => {
    expect(launchOptions(['--profile=../../x']).profileName).toBe('default');
  });

  it('reloads on a finished build, not on every saved source file', () => {
    expect(triggersReload('src\\extension.ts', true)).toBe(false);
    expect(triggersReload('dist\\.build-id', true)).toBe(true);
    expect(triggersReload('manifest.json', true)).toBe(true);
    expect(triggersReload('main.js', false)).toBe(true);
    expect(triggersReload('node_modules/a/b.js', false)).toBe(false);
    expect(triggersReload('x.chx', false)).toBe(false);
  });

  it('has the same stamp until a build or the manifest changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kalends-stamp-'));
    expect(buildStamp(dir)).toBeUndefined();
    mkdirSync(join(dir, 'dist'));
    writeFileSync(join(dir, 'dist', '.build-id'), '1');
    writeFileSync(join(dir, 'manifest.json'), '{}');
    const first = buildStamp(dir);
    expect(buildStamp(dir)).toBe(first);
    writeFileSync(join(dir, 'dist', '.build-id'), '2');
    expect(buildStamp(dir)).not.toBe(first);
    rmSync(dir, { recursive: true, force: true });
  });
});
