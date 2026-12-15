import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultServer, LOCAL_SERVER, packedServer } from './defaultServer.js';

const dirs: string[] = [];
const app = (pkg: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kalends-server-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package.json'), pkg);
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the server a new install uses', () => {
  it('reads the address packed into the app, without a path or a trailing slash', () => {
    const dir = app('{"kalends":{"server":"https://kalends.example/some/path/"}}');
    expect(packedServer(dir)).toBe('https://kalends.example');
  });

  it('ignores anything that is not a web address, and a missing or broken file', () => {
    expect(packedServer(app('{"kalends":{"server":"file:///etc/passwd"}}'))).toBeUndefined();
    expect(packedServer(app('{"kalends":{"server":5}}'))).toBeUndefined();
    expect(packedServer(app('{}'))).toBeUndefined();
    expect(packedServer(app('not json'))).toBeUndefined();
    expect(packedServer(join(tmpdir(), 'kalends-no-such-folder'))).toBeUndefined();
  });

  it('prefers the environment, then the packed address, then this computer', () => {
    const dir = app('{"kalends":{"server":"https://kalends.example"}}');
    expect(defaultServer({ KALENDS_SERVER: 'http://10.0.0.5:1' }, dir)).toBe('http://10.0.0.5:1');
    expect(defaultServer({}, dir)).toBe('https://kalends.example');
    expect(defaultServer({}, app('{}'))).toBe(LOCAL_SERVER);
  });
});
