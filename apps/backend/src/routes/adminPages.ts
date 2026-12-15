/** The admin pages: plain forms, never linked from anywhere else on the site. */
import { html } from 'hono/html';
import type { AuditEntry } from '../audit.js';
import type { Ban } from '../devs.js';
import type { Listing, Version } from '../market/market.js';
import { badge, dashboardPage, when } from '../site/dashboard.js';
import { head, logo, themeToggle, type Part } from '../site/layout.js';
import { asks, notice, rating } from './cataloguePages.js';

type Page = ReturnType<typeof html>;

const page = (title: string, content: unknown): Page =>
  html`<!doctype html>
    <html lang="en" data-side="admin">
      ${head(`${title} · Kalends`)}
      <body>
        <div class="auth">
          <aside class="auth-side">
            ${logo}
            <p><strong>Administration.</strong> For people the server's owner has listed.</p>
          </aside>
          <main class="auth-main">
            ${themeToggle}
            <div class="auth-box">
              <h1>${title}</h1>
              ${content}
            </div>
          </main>
        </div>
      </body>
    </html>`;

const alert = (error?: string) =>
  error === undefined ? '' : html`<p class="error" role="alert">${error}</p>`;

/** The email box, and the same answer for every address once a code is asked for. */
export const adminLoginPage = (step: 'email' | 'code', email = '', error?: string): Page =>
  step === 'email'
    ? page(
        'Admin',
        html`${alert(error)}
          <form method="post" action="/admin/code">
            <label
              >Email
              <input type="email" name="email" autocomplete="username" required autofocus />
            </label>
            <button type="submit" class="primary">Send me a code</button>
          </form>`,
      )
    : page(
        'Enter the code',
        html`<p>If this address is allowed, a code was sent to it.</p>
          ${alert(error)}
          <form method="post" action="/admin/verify">
            <input type="hidden" name="email" value="${email}" />
            <label
              >Code
              <input
                name="otp"
                inputmode="numeric"
                pattern="[0-9]{6}"
                maxlength="6"
                autocomplete="one-time-code"
                required
                autofocus
              />
            </label>
            <button type="submit" class="primary">Sign in</button>
          </form>
          <p class="links"><a href="/admin">Use another address</a></p>`,
      );

// ---- the approvals page ---------------------------------------------------------------------

export interface AdminData {
  readonly email: string;
  readonly username: string;
  readonly csrf: string;
  readonly endsAt: string;
  readonly waiting: readonly {
    version: Version;
    current: Version | undefined;
    publisher: string;
  }[];
  readonly published: readonly Listing[];
  readonly developers: readonly {
    id: string;
    name: string;
    email: string;
    publisher: string | undefined;
    extensions: number;
    createdAt: number;
    ban: Ban | undefined;
  }[];
  readonly reviews: readonly {
    extId: string;
    key: string;
    author: string;
    stars: number;
    text: string;
  }[];
  readonly activity: readonly AuditEntry[];
}

const hidden = (d: AdminData): Part => html`<input type="hidden" name="csrf" value="${d.csrf}" />`;

const reasonForm = (
  d: AdminData,
  action: string,
  label: string,
  fields: Record<string, string>,
): Part =>
  html`<form class="row" method="post" action="/admin/${action}">
    ${hidden(d)}${Object.entries(fields).map(
      ([k, v]) => html`<input type="hidden" name="${k}" value="${v}" />`,
    )}
    <input name="reason" placeholder="Reason" aria-label="Reason" required />
    <button>${label}</button>
  </form>`;

export const adminDashboard = (d: AdminData, error?: string): Part =>
  dashboardPage({
    side: 'admin',
    title: 'Approvals',
    who: d.email,
    current: '',
    nav: [
      { href: '#waiting', label: `Waiting (${String(d.waiting.length)})` },
      { href: '#published', label: 'Published' },
      { href: '#developers', label: 'Developers' },
      { href: '#reviews', label: 'Reviews' },
      { href: '#activity', label: 'Activity' },
    ],
    signOut: { action: '/admin/logout', csrf: d.csrf },
    body: html`${notice(error)}
      <p class="note">This session ends at ${d.endsAt}, one hour after you signed in.</p>

      <h2 id="waiting">Waiting (${d.waiting.length})</h2>
      ${d.waiting.length === 0 ? html`<p class="empty">Nothing is waiting.</p>` : ''}
      ${d.waiting.map(
        ({ version: v, current, publisher }) =>
          html`<article class="entry">
            <h3>${v.manifest.displayName}</h3>
            <div class="meta">
              ${v.id} · ${v.version} · by ${publisher} ·
              ${current === undefined ? 'first version' : `now published: ${current.version}`} ·
              ${Math.ceil(v.size / 1024)} KB ·
              <a href="/admin/package/${v.id}/${v.version}">download</a>
            </div>
            <p>${v.manifest.description}</p>
            ${asks(v.manifest, current?.manifest)}
            <form method="post" action="/admin/approve">
              ${hidden(d)}<input type="hidden" name="id" value="${v.id}" />
              <input type="hidden" name="version" value="${v.version}" />
              <button class="primary">Approve</button>
            </form>
            ${reasonForm(d, 'reject', 'Reject', { id: v.id, version: v.version })}
          </article>`,
      )}

      <h2 id="published">Published (${d.published.length})</h2>
      ${d.published.map(
        (x) =>
          html`<article class="entry">
            <h3><a href="/extensions/${x.id}">${x.name}</a></h3>
            <div class="meta">${x.id} · ${x.version} · ${rating(x)}</div>
            ${reasonForm(d, 'revoke', 'Take back all versions', { id: x.id })}
          </article>`,
      )}

      <h2 id="developers">Developers (${d.developers.length})</h2>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Developer</th>
              <th>Publisher</th>
              <th>Extensions</th>
              <th>Joined</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${d.developers.map(
              (p) =>
                html`<tr>
                  <td>
                    ${p.name}
                    <div class="meta">${p.email}</div>
                  </td>
                  <td>${p.publisher ?? '—'}</td>
                  <td>${p.extensions}</td>
                  <td>${when(p.createdAt)}</td>
                  <td>
                    ${badge(p.ban === undefined ? 'active' : 'banned')}
                    ${p.ban === undefined ? '' : html`<div class="meta">${p.ban.reason}</div>`}
                  </td>
                  <td>
                    ${
                      p.ban === undefined
                        ? reasonForm(d, 'ban', 'Ban', { dev: p.id })
                        : html`<form method="post" action="/admin/unban">
                            ${hidden(d)}<input type="hidden" name="dev" value="${p.id}" />
                            <button>Unban</button>
                          </form>`
                    }
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      <p class="meta">
        Banning signs the developer out, blocks new sign-ins and uploads, takes their approved
        versions back and refuses the ones that were waiting.
      </p>

      <h2 id="reviews">Latest reviews</h2>
      ${d.reviews.length === 0 ? html`<p class="empty">No reviews yet.</p>` : ''}
      ${d.reviews.map(
        (r) =>
          html`<article class="entry">
            <div class="meta">${'★'.repeat(r.stars)} · ${r.author} · ${r.extId}</div>
            <div>${r.text}</div>
            <form method="post" action="/admin/review/remove">
              ${hidden(d)}<input type="hidden" name="id" value="${r.extId}" />
              <input type="hidden" name="key" value="${r.key}" />
              <button>Remove</button>
            </form>
          </article>`,
      )}

      <h2 id="activity">Activity</h2>
      <div class="table-wrap">
        <table class="table">
          <tbody>
            ${d.activity.map(
              (a) =>
                html`<tr>
                  <td>${new Date(a.at).toISOString().slice(0, 16).replace('T', ' ')}</td>
                  <td>${a.actor}</td>
                  <td>${a.action}</td>
                  <td>${a.target ?? ''}${a.reason === null ? '' : ` — ${a.reason}`}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`,
  });
