import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { retireOldData } from './retire.js';

const dirs: string[] = [];
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'synqroy-retire-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const NOW = Date.parse('2026-12-15T10:00:00Z');

describe('starting fresh', () => {
  it('moves the old accounts and data aside and keeps the secret and the release files', () => {
    const dir = folder();
    for (const f of ['auth.db', 'synqroy-server.db', 'synqroy-server.db-wal', 'secret']) {
      writeFileSync(join(dir, f), 'x');
    }
    mkdirSync(join(dir, 'packages'));
    mkdirSync(join(dir, 'releases'));
    const moved = retireOldData(dir, NOW);
    expect(moved).toBe(join(dir, 'old-2026-12-15'));
    expect(existsSync(join(dir, 'old-2026-12-15', 'auth.db'))).toBe(true);
    expect(existsSync(join(dir, 'old-2026-12-15', 'packages'))).toBe(true);
    expect(existsSync(join(dir, 'auth.db'))).toBe(false);
    expect(existsSync(join(dir, 'secret'))).toBe(true);
    expect(existsSync(join(dir, 'releases'))).toBe(true);
  });

  it('does nothing on a new folder, or once the new accounts exist', () => {
    const fresh = folder();
    expect(retireOldData(fresh, NOW)).toBeUndefined();
    const done = folder();
    writeFileSync(join(done, 'auth.db'), 'x');
    writeFileSync(join(done, 'auth-user.db'), 'x');
    expect(retireOldData(done, NOW)).toBeUndefined();
    expect(existsSync(join(done, 'auth.db'))).toBe(true);
  });

  it('picks a new folder when one for the day is there', () => {
    const dir = folder();
    mkdirSync(join(dir, 'old-2026-12-15'));
    writeFileSync(join(dir, 'auth.db'), 'x');
    expect(retireOldData(dir, NOW)).toBe(join(dir, 'old-2026-12-15-2'));
  });
});
