import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveRequest, respond } from './serve.js';

const root = mkdtempSync(join(tmpdir(), 'synqroy-serve-'));
const dir = join(root, 'pkg');
const hostDir = join(root, 'host');
mkdirSync(dir);
mkdirSync(hostDir);
writeFileSync(join(dir, 'main.js'), 'export {}');
writeFileSync(join(dir, 'view.html'), '<p>hi</p>');
writeFileSync(join(dir, 'secret.pem'), 'k');
writeFileSync(join(hostDir, 'view.js'), '// bootstrap');
writeFileSync(join(root, 'outside.js'), 'outside');

const lookup = (id: string) => (id === 'a.b' ? { id, dir } : undefined);
const get = (url: string, view?: string, only = 'a.b') =>
  respond(resolveRequest(url, lookup, hostDir, view === undefined ? only : undefined), view);

describe('@security serving extension files', () => {
  it('serves package files with a policy that forbids connections', async () => {
    const r = await get('synqroy-ext://a.b/main.js');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain("connect-src 'none'");
    expect(r.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });

  it.each([
    ['synqroy-ext://a.b/%2e%2e/outside.js', 404],
    ['synqroy-ext://a.b/..%2foutside.js', 404],
    ['synqroy-ext://a.b/secret.pem', 404],
    ['synqroy-ext://a.b/missing.js', 404],
    ['synqroy-ext://a.b/__host/preload.js', 404],
    ['synqroy-ext://other.ext/main.js', 403],
    ['https://a.b/main.js', 400],
    ['synqroy-ext://user@a.b/main.js', 400],
    ['not a url', 400],
  ])('refuses %s', async (url, status) => {
    expect((await get(url)).status).toBe(status);
  });

  it('puts our bootstrap before anything in a view page', async () => {
    const r = await get('synqroy-ext://a.b/view.html', 'a.b');
    const body = await r.text();
    expect(body.startsWith('<!doctype html><script src="synqroy-ext://a.b/__host/view.js">')).toBe(
      true,
    );
    expect(r.headers.get('content-security-policy')).toContain("frame-src 'none'");
    expect((await get('synqroy-ext://a.b/__host/view.js', 'a.b')).status).toBe(200);
  });
});
