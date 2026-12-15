/** The page shape of the signed-in areas (developers, admins): a side navigation and a content area. */
import { html, raw } from 'hono/html';
import { head, logo, themeToggle, type Part } from './layout.js';

export interface NavLink {
  readonly href: string;
  readonly label: string;
}

export const dashboardPage = (page: {
  readonly title: string;
  /** Who is signed in, shown at the foot of the navigation. */
  readonly who: string;
  readonly nav: readonly NavLink[];
  readonly current: string;
  /** Where the sign-out form goes, and its hidden value. */
  readonly signOut: { readonly action: string; readonly csrf: string };
  readonly body: unknown;
  /** Whose area this is, for its accent colour; people by default. */
  readonly side?: 'user' | 'dev' | 'admin';
}): Part =>
  html`<!doctype html>
    <html lang="en" data-side="${page.side ?? 'user'}">
      ${head(`${page.title} · Kalends`)}
      <body>
        <div class="dash">
          <aside class="dash-nav">
            ${logo}
            <nav aria-label="Sections">
              ${page.nav.map(
                (n) =>
                  html`<a
                    href="${n.href}"
                    ${n.href === page.current ? raw('aria-current="page"') : ''}
                    >${n.label}</a
                  >`,
              )}
            </nav>
            <div class="dash-who">
              <span class="meta">${page.who}</span>
              <form method="post" action="${page.signOut.action}">
                <input type="hidden" name="csrf" value="${page.signOut.csrf}" />
                <button type="submit">Sign out</button>
              </form>
              ${themeToggle}
            </div>
          </aside>
          <main class="dash-main" id="main">
            <h1 class="title">${page.title}</h1>
            ${page.body}
          </main>
        </div>
      </body>
    </html>`;

const BADGES: Record<string, string> = {
  approved: 'ok',
  pending: 'wait',
  rejected: 'bad',
  revoked: 'bad',
  banned: 'bad',
  active: 'ok',
};

/** A status as a small coloured label. */
export const badge = (status: string): Part =>
  html`<span class="badge ${BADGES[status] ?? ''}">${status}</span>`;

export const when = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
