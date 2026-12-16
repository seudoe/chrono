/** The public website: landing, download, developer docs and the files they use. */
import { Hono, type Context } from 'hono';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Env } from '../http.js';
import { docPage } from './docs.js';
import { SITE_POLICY, type Part } from './layout.js';
import { privacyPage, termsPage } from './legal.js';
import { downloadPage, listReleases, type ReleaseFile } from './releases.js';

export interface SiteDirs {
  /** The style, script and pictures. */
  readonly assets: string;
  /** `docs/dev` of the repository. */
  readonly docs: string;
  /** Where release files are put. */
  readonly releases: string;
  /** Release files hosted elsewhere. When it has any, they are offered instead of the folder. */
  readonly hosted?: () => Promise<readonly ReleaseFile[]>;
}

const require = createRequire(import.meta.url);
const font = (family: string): string =>
  require.resolve(`@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`);

const CSS = 'text/css; charset=utf-8';
const SCRIPT = 'text/javascript; charset=utf-8';

export function siteRoutes(dirs: SiteDirs): Hono<Env> {
  const app = new Hono<Env>();
  const files = new Map<string, readonly [path: () => string, type: string]>([
    ['site.css', [() => join(dirs.assets, 'site.css'), CSS]],
    ['theme.js', [() => join(dirs.assets, 'theme.js'), SCRIPT]],
    ['favicon.svg', [() => join(dirs.assets, 'favicon.svg'), 'image/svg+xml']],
    ['geist.woff2', [() => font('geist'), 'font/woff2']],
    ['geist-mono.woff2', [() => font('geist-mono'), 'font/woff2']],
    ['fraunces.woff2', [() => font('fraunces'), 'font/woff2']],
    ...['week', 'month'].flatMap((view) =>
      ['dark', 'light'].map(
        (theme) =>
          [
            `shots/${view}-${theme}.png`,
            [() => join(dirs.assets, 'shots', `${view}-${theme}.png`), 'image/png'],
          ] as const,
      ),
    ),
  ]);

  app.get('/site/*', async (c) => {
    const found = files.get(c.req.path.slice('/site/'.length));
    if (found === undefined) return c.notFound();
    const body = await readFile(found[0]()).catch(() => undefined);
    if (body === undefined) return c.notFound();
    return c.body(new Uint8Array(body), 200, {
      'content-type': found[1],
      // Styles and scripts change with each release; pictures and fonts rarely.
      'cache-control':
        found[1] === CSS || found[1] === SCRIPT ? 'no-cache' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
  });

  const page = (c: Context<Env>, body: Part) =>
    c.html(body, 200, {
      'content-security-policy': SITE_POLICY,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });

  app.get('/', (c) => c.redirect('/user', 302));
  // Proves to Google Search Console that this site is ours. It has to stay for as long as that does.
  const verification = 'googleb83a23849d759cb0.html';
  app.get(`/${verification}`, (c) => c.html(`google-site-verification: ${verification}`));
  app.get('/terms', (c) => page(c, termsPage()));
  app.get('/privacy', (c) => page(c, privacyPage()));
  app.get('/download', async (c) => {
    const hosted = (await dirs.hosted?.()) ?? [];
    return page(c, downloadPage(hosted.length > 0 ? hosted : listReleases(dirs.releases)));
  });
  app.get('/download/:name', (c) => {
    // Only a name that is in the folder's own list is ever opened.
    const file = listReleases(dirs.releases).find((r) => r.name === c.req.param('name'));
    if (file === undefined) return c.notFound();
    const body = Readable.toWeb(createReadStream(join(dirs.releases, file.name)));
    return new Response(body as ReadableStream, {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(file.bytes),
        'content-disposition': `attachment; filename="${file.name.replaceAll('"', '')}"`,
        'x-content-type-options': 'nosniff',
      },
    });
  });
  app.get('/dev/docs', (c) => c.redirect('/dev/docs/getting-started', 302));
  // The old addresses keep working.
  app.get('/docs', (c) => c.redirect('/dev/docs', 301));
  app.get('/docs/:slug', (c) => c.redirect(`/dev/docs/${c.req.param('slug')}`, 301));
  app.get('/dev/docs/:slug', (c) => {
    const found = docPage(dirs.docs, c.req.param('slug'));
    return found === undefined ? c.notFound() : page(c, found);
  });
  return app;
}
