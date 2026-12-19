import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { siteRoutes } from './routes.js';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

function site() {
  const releases = join(mkdtempSync(join(tmpdir(), 'synqroy-site-')), 'releases');
  const app = siteRoutes({
    assets: here('../../site'),
    docs: here('../../../../docs/dev'),
    releases,
  });
  return { app, releases };
}

describe('the website', () => {
  it('serves the landing page with a strict policy', async () => {
    const root = await site().app.request('/');
    expect(root.status).toBe(302);
    expect(root.headers.get('location')).toBe('/user');
    // The landing page is the people's, at /user, and says nothing about SDKs or documents.
    const { homePage } = await import('./home.js');
    const text = String(await homePage(undefined));
    expect(text).toContain('Download Synqroy');
    expect(text).toContain('href="/extensions"');
    expect(text).not.toMatch(/href="\/(app|store|docs|dev)/);
    expect(text).not.toMatch(/SDK|manifest/i);
    expect(text).not.toContain('<style');
  });

  it('serves its own files and nothing else', async () => {
    const { app } = site();
    for (const path of [
      'site.css',
      'theme.js',
      'favicon.svg',
      'geist.woff2',
      'geist-mono.woff2',
      'fraunces.woff2',
    ]) {
      expect((await app.request(`/site/${path}`)).status, path).toBe(200);
    }
    for (const path of ['nope', '..%2Fpackage.json', 'shots/other.png']) {
      expect((await app.request(`/site/${path}`)).status, path).toBe(404);
    }
  });

  it('serves the Search Console verification file', async () => {
    const res = await site().app.request('/googleb83a23849d759cb0.html');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('google-site-verification: googleb83a23849d759cb0.html');
  });

  it('offers only the releases that are there', async () => {
    const { app, releases } = site();
    const empty = await (await app.request('/download')).text();
    expect(empty).toContain('coming soon');
    expect(empty).not.toContain('href="/download/');

    mkdirSync(releases);
    writeFileSync(join(releases, 'Synqroy-1.0.0.AppImage'), 'linux');
    writeFileSync(join(releases, 'notes.txt'), 'private');
    const page = await (await app.request('/download')).text();
    expect(page).toContain('href="/download/Synqroy-1.0.0.AppImage"');
    expect(page).toContain('Installer (.exe): coming soon');
    const file = await app.request('/download/Synqroy-1.0.0.AppImage');
    expect(file.headers.get('content-disposition')).toContain('attachment');
    expect(await file.text()).toBe('linux');
    for (const name of ['notes.txt', '..%2Fsecret', 'missing.exe']) {
      expect((await app.request(`/download/${name}`)).status, name).toBe(404);
    }
  });

  it('has terms and a privacy policy, linked to each other', async () => {
    const { app } = site();
    for (const [path, other] of [
      ['/terms', '/privacy'],
      ['/privacy', '/terms'],
    ] as const) {
      const res = await app.request(path);
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).toContain(`href="${other}"`);
    }
  });

  it('renders every document, and links between them', async () => {
    const { app } = site();
    expect((await app.request('/dev/docs')).headers.get('location')).toBe(
      '/dev/docs/getting-started',
    );
    expect((await app.request('/docs/testing')).headers.get('location')).toBe('/dev/docs/testing');
    const first = await (await app.request('/dev/docs/getting-started')).text();
    const links = [...first.matchAll(/href="\/dev\/docs\/([a-z-]+)/g)].map((m) => m[1]!);
    expect(new Set(links).size).toBeGreaterThan(10);
    for (const slug of new Set(links)) {
      const res = await app.request(`/dev/docs/${slug}`);
      expect(res.status, slug).toBe(200);
      const text = await res.text();
      expect(text, slug).toContain('class="prose"');
      // No link may point at a file in the repository.
      expect(text, slug).not.toMatch(/href="[^"#]*\.md["#]/);
    }
    expect((await app.request('/dev/docs/nothing')).status).toBe(404);
  });
});
