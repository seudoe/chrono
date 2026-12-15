import { Hono } from 'hono';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Env } from './http.js';
import { serveWeb } from './web.js';

function server(): Hono<Env> {
  const outer = mkdtempSync(join(tmpdir(), 'kalends-web-'));
  const dir = join(outer, 'dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(outer, 'secret.txt'), 'secret');
  writeFileSync(join(dir, 'index.html'), '<title>Kalends</title>');
  writeFileSync(join(dir, 'assets', 'a.js'), 'export {}');
  writeFileSync(join(dir, 'ext-host.html'), '<script>go()</script>');
  writeFileSync(join(dir, 'ext-view.html'), '<script>show()</script>');
  const app = new Hono<Env>();
  serveWeb(app, dir);
  return app;
}

describe('serving the web app', () => {
  it('serves the page for its own addresses, with a strict policy', async () => {
    const app = server();
    for (const path of ['/callback?code=x', '/user/pat/calendar']) {
      const res = await app.request(path);
      expect(await res.text()).toContain('Kalends');
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    }
    const script = await app.request('/assets/a.js');
    expect(script.headers.get('content-type')).toContain('javascript');
  });

  it('locks down the page that runs extension code', async () => {
    const res = await server().request('/ext-host.html');
    const policy = res.headers.get('content-security-policy') ?? '';
    expect(policy).toContain('sandbox allow-scripts;');
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).toContain("connect-src 'none'");
    expect(policy).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+' data:;/);
  });

  it('locks down the page that shows an extension view', async () => {
    const res = await server().request('/ext-view.html');
    const policy = res.headers.get('content-security-policy') ?? '';
    expect(policy).toContain('sandbox allow-scripts;');
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).toContain("connect-src 'none'");
    expect(policy).toContain("frame-src 'none'");
    expect(policy).toContain('img-src data: blob:');
    expect(policy).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+' data: 'wasm-unsafe-eval';/);
  });

  it('never serves anything outside its folder, or the API paths', async () => {
    const app = server();
    // Addresses without an extension are the website's, so only the app's own are answered here.
    for (const path of [
      '/..%2Fsecret.txt',
      '/%2e%2e/secret.txt',
      '/v1/anything',
      '/nope.js',
      '/anywhere',
      '/user/pat/extensions',
      '/dev/pat/x',
    ]) {
      expect((await app.request(path)).status, path).toBe(404);
    }
  });
});
