import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appCommand, launchApp } from './app.js';

describe('launchApp', () => {
  it('runs an executable directly and refuses a missing one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kalends-app-'));
    writeFileSync(join(dir, 'Kalends.exe'), '');
    expect(appCommand(join(dir, 'Kalends.exe')).args).toEqual([]);
    expect(() => appCommand(join(dir, 'nope'))).toThrow('no app');
    rmSync(dir, { recursive: true, force: true });
  });

  it('says how to name the app', async () => {
    const before = process.env.KALENDS_APP_PATH;
    delete process.env.KALENDS_APP_PATH;
    await expect(launchApp()).rejects.toThrow('kalends test --driver');
    if (before !== undefined) process.env.KALENDS_APP_PATH = before;
  });
});
