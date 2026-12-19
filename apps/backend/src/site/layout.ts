/** What every website page shares: head, header, footer and the logo. */
import { html, raw } from 'hono/html';

export type Part = ReturnType<typeof html>;

export const PRODUCT = 'Synqroy';

/** Only this site's own files; no inline script or style. */
export const SITE_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** A calendar header over event bars and a deadline dot; site.css colours it per theme. */
export const mark = raw(
  '<svg viewBox="0 0 256 256" aria-hidden="true"><g class="mark-accent"><rect x="70" y="20" width="28" height="32" rx="14"/><rect x="158" y="20" width="28" height="32" rx="14"/><path d="M28 68A26 26 0 0 1 54 42H202A26 26 0 0 1 228 68V78A10 10 0 0 1 218 88H38A10 10 0 0 1 28 78Z"/><circle cx="201" cy="132" r="27"/></g><g class="mark-ink"><rect x="28" y="106" width="124" height="52" rx="14"/><path d="M28 190A14 14 0 0 1 42 176H74A14 14 0 0 1 88 190V214A14 14 0 0 1 74 228H54A26 26 0 0 1 28 202Z"/><path d="M106 190A14 14 0 0 1 120 176H214A14 14 0 0 1 228 190V202A26 26 0 0 1 202 228H120A14 14 0 0 1 106 214Z"/></g></svg>',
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
    note: 'Build for Synqroy.',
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
