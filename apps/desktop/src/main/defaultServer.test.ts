import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultServer, LOCAL_SERVER, packedServer } from './defaultServer.js';

const dirs: string[] = [];
const app = (pkg: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'synqroy-server-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package.json'), pkg);
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the server a new install uses', () => {
  it('reads the address packed into the app, without a path or a trailing slash', () => {
    const dir = app('{"synqroy":{"server":"https://synqroy.example/some/path/"}}');
    expect(packedServer(dir)).toBe('https://synqroy.example');
  });

  it('ignores anything that is not a web address, and a missing or broken file', () => {
    expect(packedServer(app('{"synqroy":{"server":"file:///etc/passwd"}}'))).toBeUndefined();
    expect(packedServer(app('{"synqroy":{"server":5}}'))).toBeUndefined();
    expect(packedServer(app('{}'))).toBeUndefined();
    expect(packedServer(app('not json'))).toBeUndefined();
    expect(packedServer(join(tmpdir(), 'synqroy-no-such-folder'))).toBeUndefined();
  });

  it('prefers the environment, then the packed address, then this computer', () => {
    const dir = app('{"synqroy":{"server":"https://synqroy.example"}}');
    expect(defaultServer({ SYNQROY_SERVER: 'http://10.0.0.5:1' }, dir)).toBe('http://10.0.0.5:1');
    expect(defaultServer({}, dir)).toBe('https://synqroy.example');
    expect(defaultServer({}, app('{}'))).toBe(LOCAL_SERVER);
  });
});
