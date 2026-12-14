import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { siteRoutes } from './routes.js';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

function site() {
  const releases = join(mkdtempSync(join(tmpdir(), 'chrono-site-')), 'releases');
  const app = siteRoutes({
    assets: here('../../site'),
    docs: here('../../../../docs/dev'),
    releases,
  });
  return { app, releases };
}

describe('the website', () => {
  it('serves the landing page with a strict policy', async () => {
    const res = await site().app.request('/');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    const text = await res.text();
    expect(text).toContain('Download Kalends');
    expect(text).toContain('href="/app"');
    expect(text).not.toContain('<style');
  });

  it('serves its own files and nothing else', async () => {
    const { app } = site();
    for (const path of ['site.css', 'theme.js', 'favicon.svg', 'geist.woff2', 'geist-mono.woff2']) {
      expect((await app.request(`/site/${path}`)).status, path).toBe(200);
    }
    for (const path of ['nope', '..%2Fpackage.json', 'shots/other.png']) {
      expect((await app.request(`/site/${path}`)).status, path).toBe(404);
    }
  });

  it('offers only the releases that are there', async () => {
    const { app, releases } = site();
    const empty = await (await app.request('/download')).text();
    expect(empty).toContain('coming soon');
    expect(empty).not.toContain('href="/download/');

    mkdirSync(releases);
    writeFileSync(join(releases, 'Kalends-1.0.0.AppImage'), 'linux');
    writeFileSync(join(releases, 'notes.txt'), 'private');
    const page = await (await app.request('/download')).text();
    expect(page).toContain('href="/download/Kalends-1.0.0.AppImage"');
    expect(page).toContain('Installer (.exe): coming soon');
    const file = await app.request('/download/Kalends-1.0.0.AppImage');
    expect(file.headers.get('content-disposition')).toContain('attachment');
    expect(await file.text()).toBe('linux');
    for (const name of ['notes.txt', '..%2Fsecret', 'missing.exe']) {
      expect((await app.request(`/download/${name}`)).status, name).toBe(404);
    }
  });

  it('renders every document, and links between them', async () => {
    const { app } = site();
    expect((await app.request('/docs')).headers.get('location')).toBe('/docs/getting-started');
    const first = await (await app.request('/docs/getting-started')).text();
    const links = [...first.matchAll(/href="\/docs\/([a-z-]+)/g)].map((m) => m[1]!);
    expect(new Set(links).size).toBeGreaterThan(10);
    for (const slug of new Set(links)) {
      const res = await app.request(`/docs/${slug}`);
      expect(res.status, slug).toBe(200);
      const text = await res.text();
      expect(text, slug).toContain('class="prose"');
      // No link may point at a file in the repository.
      expect(text, slug).not.toMatch(/href="[^"#]*\.md["#]/);
    }
    expect((await app.request('/docs/nothing')).status).toBe(404);
  });
});
