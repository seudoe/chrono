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

/** The site has two sides that share a look and nothing else: people, and extension developers. */
export type Audience = 'user' | 'dev';
export type Section = 'extensions' | 'docs' | 'download';

interface Side {
  readonly home: string;
  readonly nav: readonly [Section, string, string][];
  readonly login: readonly [href: string, label: string];
  readonly foot: readonly [href: string, label: string][];
  readonly note: string;
}

const SIDES: Record<Audience, Side> = {
  user: {
    home: '/user',
    nav: [
      ['extensions', '/extensions', 'Extensions'],
      ['download', '/download', 'Download'],
    ],
    login: ['/user/login', 'Log in'],
    foot: [
      ['/download', 'Download'],
      ['/extensions', 'Extensions'],
      ['/user/login', 'Log in'],
      ['/terms', 'Terms'],
      ['/privacy', 'Privacy'],
    ],
    note: 'A calendar you can build on.',
  },
  dev: {
    home: '/dev',
    nav: [
      ['docs', '/dev/docs', 'Documentation'],
      ['extensions', '/extensions', 'Extensions'],
    ],
    login: ['/dev/login', 'Developer log in'],
    foot: [
      ['/dev/docs', 'Documentation'],
      ['/extensions', 'Extensions'],
      ['/dev/login', 'Log in'],
      ['/terms', 'Terms'],
      ['/privacy', 'Privacy'],
    ],
    note: 'Build for Kalends.',
  },
};

const logoFor = (home: string): Part =>
  html`<a class="logo" href="${home}">${mark}<span>${PRODUCT}</span></a>`;

export const sitePage = (page: {
  readonly title: string;
  readonly description?: string;
  readonly section?: Section;
  /** Which side of the site the page belongs to; people by default. */
  readonly audience?: Audience;
  /** Replaces the log in button when someone is signed in on this side. */
  readonly account?: { readonly href: string; readonly label: string } | undefined;
  readonly body: unknown;
}): Part => {
  const side = SIDES[page.audience ?? 'user'];
  const [loginHref, loginLabel] =
    page.account === undefined ? side.login : [page.account.href, page.account.label];
  return html`<!doctype html>
    <html lang="en" data-side="${page.audience ?? 'user'}">
      ${head(page.title, page.description)}
      <body>
        <a class="skip" href="#main">Skip to content</a>
        <header class="top">
          <div class="wrap">
            ${logoFor(side.home)}
            <nav aria-label="Main">
              ${side.nav.map(
                ([id, href, label]) =>
                  html`<a href="${href}" ${id === page.section ? raw('aria-current="page"') : ''}
                    >${label}</a
                  >`,
              )}
            </nav>
            <div class="end">
              ${themeToggle}
              <a class="btn small primary" href="${loginHref}">${loginLabel}</a>
            </div>
          </div>
        </header>
        <main id="main">${page.body}</main>
        <footer class="foot">
          <div class="wrap">
            <div>
              ${logoFor(side.home)}
              <p class="note">${side.note}</p>
            </div>
            <nav aria-label="Footer">
              ${side.foot.map(([href, label]) => html`<a href="${href}">${label}</a>`)}
            </nav>
          </div>
        </footer>
      </body>
    </html>`;
};
