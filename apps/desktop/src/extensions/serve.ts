/**
 * Protocol handlers for extensions (prompt 05 §5.1): `chrono-ext://<id>/<path>` serves files of an
 * installed package, read-only, confined to its directory, with a CSP per kind. Pure resolution
 * here; the Electron wiring is at the bottom.
 */
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, normalize, resolve as resolvePath, sep } from 'node:path';
import { EXT_SCHEME, HOST_PREFIX } from '@chrono/host/config';

export interface ServedPackage {
  readonly id: string;
  /** The version directory that holds `manifest.json`. */
  readonly dir: string;
}
export type PackageResolver = (id: string) => ServedPackage | undefined;

const MIME: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

export function workerCsp(id: string): string {
  return `default-src 'none'; script-src ${EXT_SCHEME}://${id} 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'`;
}

export function uiCsp(id: string): string {
  const o = `${EXT_SCHEME}://${id}`;
  return [
    "default-src 'none'",
    `script-src ${o} 'wasm-unsafe-eval'`,
    `style-src ${o} 'unsafe-inline'`,
    `img-src ${o} data: blob:`,
    `font-src ${o} data:`,
    `media-src ${o} blob:`,
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    'frame-ancestors chrono-app:',
  ].join('; ');
}

/** Our bootstrap page: it may start the worker and nothing else. */
export function hostCsp(id: string): string {
  const o = `${EXT_SCHEME}://${id}`;
  return `default-src 'none'; script-src ${o}${HOST_PREFIX}; worker-src ${o}; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
}

export const COMMON_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
} as const;

export type Resolution =
  | {
      readonly kind: 'file';
      readonly path: string;
      readonly mime: string;
      readonly csp: string;
      /** Package files must stay inside this directory after symlinks resolve; ours are trusted. */
      readonly confine?: string;
    }
  | { readonly kind: 'error'; readonly status: 400 | 403 | 404 };

/** Splits and cleans the request path. Returns undefined for anything that smells like traversal. */
export function cleanPath(rawPath: string): string | undefined {
  if (/%2f|%5c|%00|%2e%2e/i.test(rawPath)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return undefined;
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p === '..' || p === '.' || /^[a-zA-Z]:/.test(p))) return undefined;
  return parts.join('/');
}

/**
 * Maps a request to a file. `hostDir` is our trusted bootstrap directory (inside the app).
 * Request hosts are lower-cased by the URL parser, and ids are lower-case by construction.
 */
export function resolveRequest(
  rawUrl: string,
  lookup: PackageResolver,
  hostDir: string,
  /** The only id this session may read (per-extension partitions); undefined = any. */
  only?: string,
): Resolution {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { kind: 'error', status: 400 };
  }
  if (url.protocol !== `${EXT_SCHEME}:` || url.username !== '' || url.password !== '') {
    return { kind: 'error', status: 400 };
  }
  const id = url.hostname;
  if (only !== undefined && id !== only) return { kind: 'error', status: 403 };
  const pkg = lookup(id);
  if (pkg === undefined) return { kind: 'error', status: 404 };
  const rel = cleanPath(url.pathname);
  if (rel === undefined || rel === '') return { kind: 'error', status: 404 };

  if (`/${rel}`.startsWith(HOST_PREFIX)) {
    const name = rel.slice(HOST_PREFIX.length - 1);
    if (name !== 'host.html' && name !== 'host.js' && name !== 'view.js')
      return { kind: 'error', status: 404 };
    return {
      kind: 'file',
      path: join(hostDir, name),
      mime: MIME[extname(name)] ?? 'text/plain',
      csp: hostCsp(id),
    };
  }
  const base = normalize(pkg.dir + sep);
  const file = normalize(join(pkg.dir, rel));
  if (!file.startsWith(base)) return { kind: 'error', status: 403 };
  const mime = MIME[extname(file).toLowerCase()];
  if (mime === undefined) return { kind: 'error', status: 404 };
  const ui = extname(file).toLowerCase() === '.html';
  return {
    kind: 'file',
    path: file,
    mime,
    csp: ui ? uiCsp(id) : workerCsp(id),
    confine: pkg.dir,
  };
}

/** Builds the `Response` for a resolution, re-checking the real path (symlinks, junctions). */
export async function respond(r: Resolution, view?: string): Promise<Response> {
  if (r.kind === 'error') return new Response('Not available', { status: r.status });
  try {
    if (r.confine !== undefined) {
      const real = await realpath(r.path);
      const root = await realpath(r.confine);
      if (!normalize(real).startsWith(normalize(resolvePath(root) + sep))) {
        return new Response('Forbidden', { status: 403 });
      }
    }
    let body: Buffer = await readFile(r.path);
    const headers: Record<string, string> = {
      ...COMMON_HEADERS,
      'Content-Type': r.mime,
      'Content-Security-Policy': r.csp,
    };
    if (view !== undefined) {
      // The view frame has an opaque origin, so its own files count as cross-origin.
      headers['Cross-Origin-Resource-Policy'] = 'cross-origin';
      headers['Access-Control-Allow-Origin'] = '*';
      headers['X-DNS-Prefetch-Control'] = 'off';
      if (r.confine !== undefined && r.mime.startsWith('text/html')) {
        // Ours goes first, so nothing in the page runs before the bootstrap.
        const script = `${EXT_SCHEME}://${view}${HOST_PREFIX}view.js`;
        const head = `<!doctype html><script src="${script}"></script>`;
        body = Buffer.concat([Buffer.from(head), body]);
      }
    }
    return new Response(new Uint8Array(body), { headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
