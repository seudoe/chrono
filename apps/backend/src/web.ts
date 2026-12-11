/** Serves the built web app, so it and the API share one address. */
import type { Hono } from 'hono';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import type { Env } from './http.js';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** Scripts and requests only from here: the tokens in this page must not be readable by others. */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** The page that runs extension code. */
const EXTENSION_HOST = 'ext-host.html';

/**
 * No origin (so none of this site's storage), no network, and no script but its own one block and
 * the data address it starts as a worker, which
 * inherits this policy.
 */
function extensionPolicy(page: string): string {
  const script = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '';
  const hash = createHash('sha256').update(script.replaceAll('\r\n', '\n')).digest('base64');
  return [
    'sandbox allow-scripts',
    "default-src 'none'",
    `script-src 'sha256-${hash}' data:`,
    'worker-src data:',
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

export function serveWeb(app: Hono<Env>, dir: string): void {
  const root = resolve(dir);
  app.get('*', async (c, next) => {
    const path = c.req.path;
    if (path.startsWith('/v1/') || path.startsWith('/api/')) return next();
    // The app's own addresses have no extension; each of them is the one page.
    const name = extname(path) === '' ? 'index.html' : decodeURIComponent(path.slice(1));
    const file = resolve(join(root, name));
    if (!file.startsWith(root + sep)) return next();
    const body = await readFile(file).catch(() => undefined);
    if (body === undefined) return next();
    return c.body(new Uint8Array(body), 200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': name.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'content-security-policy':
        name === EXTENSION_HOST ? extensionPolicy(new TextDecoder().decode(body)) : POLICY,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
  });
}
