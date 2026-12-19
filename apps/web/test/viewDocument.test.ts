// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { viewDocument } from '../src/viewDocument.js';

const files: Record<string, string> = {
  'ui/index.html': `<!doctype html>
    <link rel="stylesheet" href="style.css">
    <style>h1 { background: url('../icons/a.svg') }</style>
    <h1>Board</h1>
    <img src="/icons/a.svg"><img src="https://tracker.invalid/p.png"><img src="missing.png">
    <script src="./main.js?v=1"></script>`,
  'ui/style.css': '@import "more.css"; body { background: url(#gradient) }',
  'ui/more.css': 'p { background: url(data:image/png;base64,AA==) }',
  'ui/main.js': 'const note = "é";',
  'icons/a.svg': '<svg/>',
};

const read = (path: string): Promise<Uint8Array | undefined> => {
  const text = files[path];
  return Promise.resolve(text === undefined ? undefined : new TextEncoder().encode(text));
};

const decode = (address: string): string =>
  new TextDecoder().decode(
    Uint8Array.from(atob(address.slice(address.indexOf(',') + 1)), (c) => c.charCodeAt(0)),
  );

describe('a view as one document', () => {
  it('puts the files of the package inside, between the bootstrap and the ready mark', async () => {
    const html = (await viewDocument('ui/index.html', read, 'boot();')) ?? '';
    const page = new DOMParser().parseFromString(html, 'text/html');
    const scripts = [...page.querySelectorAll('script')].map((s) => decode(s.src));
    expect(scripts).toEqual([
      'boot();',
      'const note = "é";',
      "parent.postMessage({ type: 'synqroy-view-ready' }, '*');",
    ]);
    const sheet = decode(page.querySelector('link')?.href ?? '');
    expect(sheet).toContain('@import url("data:text/css');
    expect(sheet).toContain('url(#gradient)');
    expect(page.querySelector('style')?.textContent).toContain('url("data:image/svg+xml');
    const images = [...page.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(images[0]).toMatch(/^data:image\/svg\+xml;base64,/);
    // Left as written: the policy of the frame refuses the first, and there is no second.
    expect(images.slice(1)).toEqual(['https://tracker.invalid/p.png', 'missing.png']);
  });

  it('is nothing when the page is not in the package', async () => {
    expect(await viewDocument('ui/none.html', read, '')).toBeNull();
  });
});
