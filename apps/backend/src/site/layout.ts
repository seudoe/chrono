/** What every website page shares: head, header, footer and the logo. */
import { html, raw } from 'hono/html';

export type Part = ReturnType<typeof html>;

export const PRODUCT = 'Kalends';

/** Only this site's own files; no inline script or style. */
export const SITE_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** A K whose arm is the new crescent: the day the Kalends were called. */
export const mark = raw(
  '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="km" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#aac8ff"/><stop offset="1" stop-color="#b79cff"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#km)"/><rect x="16" y="14" width="8.5" height="36" rx="4.25" fill="#10121a"/><path d="M49 13C36 16 28 23 28 32s8 16 21 19c-7-6-11-12-11-19s4-13 11-19Z" fill="#10121a"/></svg>',
);

export const themeToggle = raw(
  '<button type="button" class="icon-btn" data-theme-toggle aria-label="Switch between light and dark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/></svg></button>',
);

export const logo = html`<a class="logo" href="/">${mark}<span>${PRODUCT}</span></a>`;

export const head = (title: string, description?: string): Part =>
  html`<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    ${description === undefined ? '' : html`<meta name="description" content="${description}" />`}
    <link rel="icon" href="/site/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/site/site.css" />
    <script src="/site/theme.js"></script>
  </head>`;

export type Section = 'store' | 'docs' | 'download';

const NAV: readonly [Section, string, string][] = [
  ['store', '/store', 'Extensions'],
  ['docs', '/docs', 'Developers'],
  ['download', '/download', 'Download'],
];

export const sitePage = (page: {
  readonly title: string;
  readonly description?: string;
  readonly section?: Section;
  readonly body: unknown;
}): Part =>
  html`<!doctype html>
    <html lang="en">
      ${head(page.title, page.description)}
      <body>
        <a class="skip" href="#main">Skip to content</a>
        <header class="top">
          <div class="wrap">
            ${logo}
            <nav aria-label="Main">
              ${NAV.map(
                ([id, href, label]) =>
                  html`<a href="${href}" ${id === page.section ? raw('aria-current="page"') : ''}
                    >${label}</a
                  >`,
              )}
            </nav>
            <div class="end">
              ${themeToggle}
              <a class="btn small primary" href="/app">Open web app</a>
            </div>
          </div>
        </header>
        <main id="main">${page.body}</main>
        <footer class="foot">
          <div class="wrap">
            <div>
              ${logo}
              <p class="note">A calendar you can build on.</p>
            </div>
            <nav aria-label="Footer">
              <a href="/download">Download</a>
              <a href="/app">Web app</a>
              <a href="/store">Extensions</a>
              <a href="/docs">Developer docs</a>
              <a href="/store/publish">Publish</a>
            </nav>
          </div>
        </footer>
      </body>
    </html>`;
