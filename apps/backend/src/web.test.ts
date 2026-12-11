import { Hono } from 'hono';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Env } from './http.js';
import { serveWeb } from './web.js';

function server(): Hono<Env> {
  const outer = mkdtempSync(join(tmpdir(), 'chrono-web-'));
  const dir = join(outer, 'dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(outer, 'secret.txt'), 'secret');
  writeFileSync(join(dir, 'index.html'), '<title>Chrono</title>');
  writeFileSync(join(dir, 'assets', 'a.js'), 'export {}');
  const app = new Hono<Env>();
  serveWeb(app, dir);
  return app;
}

describe('serving the web app', () => {
  it('serves the page for its own addresses, with a strict policy', async () => {
    const app = server();
    for (const path of ['/', '/callback?code=x']) {
      const res = await app.request(path);
      expect(await res.text()).toContain('Chrono');
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    }
    const script = await app.request('/assets/a.js');
    expect(script.headers.get('content-type')).toContain('javascript');
  });

  it('never serves anything outside its folder, or the API paths', async () => {
    const app = server();
    for (const path of ['/..%2Fsecret.txt', '/%2e%2e/secret.txt', '/v1/anything', '/nope.js']) {
      expect((await app.request(path)).status, path).toBe(404);
    }
  });
});
