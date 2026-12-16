/** The developer pages: landing, sign-in, and the signed-in dashboard. Plain forms. */
import { html, raw } from 'hono/html';
import type { Market, Version } from '../market/market.js';
import { badge, dashboardPage, when, type NavLink } from '../site/dashboard.js';
import { head, logo, sitePage, themeToggle, type Part } from '../site/layout.js';
import { userMarkdown } from '../site/userText.js';
import { asks, monogram, notice, rating } from './cataloguePages.js';

export const MIN_PASSWORD = 8;
const NAMES: Record<string, string> = { google: 'Google', github: 'GitHub' };

export interface DevViewer {
  readonly email: string;
  readonly name: string;
  readonly username: string;
  readonly csrf: string;
}

const base = (v: DevViewer): string => `/dev/${v.username}`;
const csrf = (v: DevViewer): Part => html`<input type="hidden" name="csrf" value="${v.csrf}" />`;

// ---- before signing in ----------------------------------------------------------------------

export const devLanding = (signedInAs: string | undefined): Part =>
  sitePage({
    title: 'Build for Kalends',
    description: 'Write extensions for Kalends and publish them to the extensions catalogue.',
    audience: 'dev',
    account:
      signedInAs === undefined ? undefined : { href: `/dev/${signedInAs}`, label: 'Dashboard' },
    body: html`<section class="hero">
      <div class="wrap">
        <p class="eyebrow">For developers</p>
        <h1>Build for Kalends</h1>
        <p class="lede">
          Extensions add views, commands and ideas to the calendar. Write one with the SDK, upload
          it, and once it is approved anyone can install it from the extensions catalogue.
        </p>
        <div class="actions">
          ${
            signedInAs === undefined
              ? html`<a class="btn primary" href="/dev/login">Log in or register</a>`
              : html`<a class="btn primary" href="/dev/${signedInAs}">Open your dashboard</a>`
          }
          <a class="btn" href="/dev/docs">Read the documentation</a>
        </div>
        <ol class="steps">
          <li>Build and test your extension with the command line tools.</li>
          <li>Upload the package. Automatic checks run on every upload.</li>
          <li>An admin reviews what it asks for, and approves or refuses it.</li>
        </ol>
      </div>
    </section>`,
  });

export const authPage = (
  title: string,
  content: unknown,
  aside: unknown = html`<strong>For people who build extensions.</strong> Publish to the Kalends
    extensions catalogue.`,
  side: 'user' | 'dev' = 'dev',
): Part =>
  html`<!doctype html>
    <html lang="en" data-side="${side}">
      ${head(`${title} · Kalends`)}
      <body>
        <div class="auth">
          <aside class="auth-side">
            ${logo}
            <p>${aside}</p>
          </aside>
          <main class="auth-main">
            ${themeToggle}
            <div class="auth-box">
              <h1>${title}</h1>
              ${content}
              <p class="meta auth-legal">
                By continuing you agree to the <a href="/terms">terms</a> and the
                <a href="/privacy">privacy policy</a>.
              </p>
            </div>
          </main>
        </div>
      </body>
    </html>`;

export const devLoginPage = (
  tab: 'login' | 'register',
  social: readonly string[],
  error?: string,
  values: { name?: string; email?: string } = {},
): Part =>
  authPage(
    tab === 'login' ? 'Developer log in' : 'Create a developer account',
    html`<nav class="tabbar" aria-label="Log in or register">
        <a href="/dev/login" ${tab === 'login' ? raw('aria-current="page"') : ''}>Log in</a>
        <a href="/dev/login?tab=register" ${tab === 'register' ? raw('aria-current="page"') : ''}
          >Register</a
        >
      </nav>
      ${notice(error)}
      ${social.map(
        (p) => html`<a class="btn wide" href="/dev/social/${p}">Continue with ${NAMES[p] ?? p}</a>`,
      )}
      ${social.length === 0 ? '' : html`<p class="meta">or with your email</p>`}
      ${
        tab === 'login'
          ? html`<form method="post" action="/dev/login">
              <label
                >Email
                <input
                  type="email"
                  name="email"
                  value="${values.email ?? ''}"
                  autocomplete="username"
                  required
                />
              </label>
              <label
                >Password
                <input
                  type="password"
                  name="password"
                  autocomplete="current-password"
                  maxlength="128"
                  required
                />
              </label>
              <button type="submit" class="primary">Log in</button>
            </form>`
          : html`<form method="post" action="/dev/register">
              <label
                >Name
                <input
                  name="name"
                  value="${values.name ?? ''}"
                  autocomplete="name"
                  maxlength="80"
                  required
                />
              </label>
              <label
                >Email
                <input
                  type="email"
                  name="email"
                  value="${values.email ?? ''}"
                  autocomplete="username"
                  required
                />
              </label>
              <label
                >Password (at least ${MIN_PASSWORD} characters)
                <input
                  type="password"
                  name="password"
                  autocomplete="new-password"
                  minlength="${MIN_PASSWORD}"
                  maxlength="128"
                  required
                />
              </label>
              <button type="submit" class="primary">Create account</button>
            </form>`
      }
      <p class="links"><a href="/dev">About publishing</a></p>`,
  );

// ---- signed in --------------------------------------------------------------------------------

const nav = (v: DevViewer): NavLink[] => [
  { href: base(v), label: 'Dashboard' },
  { href: `${base(v)}/extensions`, label: 'Extensions' },
  { href: `${base(v)}/settings`, label: 'Settings' },
  { href: `${base(v)}/access-tokens`, label: 'Access tokens' },
  { href: `${base(v)}/trusted-publishers`, label: 'Trusted publishers' },
  { href: '/dev/docs', label: 'Documentation' },
  { href: '/extensions', label: 'All extensions' },
];

const shell = (v: DevViewer, title: string, current: string, body: unknown): Part =>
  dashboardPage({
    side: 'dev',
    title,
    who: v.email,
    nav: nav(v),
    current,
    signOut: { action: '/dev/logout', csrf: v.csrf },
    body,
  });

/** One extension with its versions, newest first. */
export interface Row {
  readonly id: string;
  readonly versions: readonly Version[];
}

export function rowsOf(versions: readonly Version[]): Row[] {
  const byId = new Map<string, Version[]>();
  for (const v of versions) byId.set(v.id, [...(byId.get(v.id) ?? []), v]);
  return [...byId].map(([id, list]) => ({
    id,
    versions: list.sort((a, b) => b.uploadedAt - a.uploadedAt),
  }));
}

const table = (v: DevViewer, rows: readonly Row[]): Part =>
  rows.length === 0
    ? html`<p class="empty">You have not uploaded anything yet.</p>`
    : html`<div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Extension</th>
              <th>Latest version</th>
              <th>Status</th>
              <th>Uploaded</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const latest = r.versions[0];
              return html`<tr>
                <td>
                  <a href="${base(v)}/${r.id}">${latest?.manifest.displayName ?? r.id}</a>
                  <div class="meta">${r.id}</div>
                </td>
                <td>${latest?.version ?? ''}</td>
                <td>
                  ${badge(latest?.status ?? 'pending')}
                  ${latest?.reason === undefined || latest.reason === null ? '' : html`<div class="meta">${latest.reason}</div>`}
                </td>
                <td>${latest === undefined ? '' : when(latest.uploadedAt)}</td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>`;

export const dashboardBody = (
  v: DevViewer,
  publisher: string | undefined,
  rows: readonly Row[],
): Part => {
  const all = rows.flatMap((r) => r.versions);
  const count = (s: string): number => all.filter((x) => x.status === s).length;
  return shell(
    v,
    `Hello, ${v.name}`,
    base(v),
    html`${
        publisher === undefined
          ? html`<p class="note">
              You have no publisher name yet. Choose one under
              <a href="${base(v)}/settings">Settings</a> before you upload.
            </p>`
          : ''
      }
      <div class="cards-row">
        <div class="stat"><strong>${rows.length}</strong>extensions</div>
        <div class="stat"><strong>${count('approved')}</strong>approved versions</div>
        <div class="stat"><strong>${count('pending')}</strong>waiting for review</div>
        <div class="stat">
          <strong>${count('rejected') + count('revoked')}</strong>refused or taken back
        </div>
      </div>
      <h2>Your extensions</h2>
      ${table(v, rows)}`,
  );
};

const uploadForm = (v: DevViewer): Part =>
  html`<form class="row" method="post" action="${base(v)}/upload" enctype="multipart/form-data">
      ${csrf(v)}
      <input type="file" name="package" accept=".chx" required aria-label="Package" />
      <button class="primary">Upload</button>
    </form>
    <p class="meta">Make the file with <code>kalends package</code>.</p>`;

export const extensionsBody = (
  v: DevViewer,
  state: { publisher: string | undefined; rows: readonly Row[]; error?: string; done?: string },
): Part =>
  shell(
    v,
    'Extensions',
    `${base(v)}/extensions`,
    html`${notice(state.error)}${state.done === undefined ? '' : html`<p class="note">${state.done}</p>`}
      ${
        state.publisher === undefined
          ? html`<p class="note">
              Choose a publisher name in <a href="${base(v)}/settings">Settings</a> first.
            </p>`
          : html`<h2>Upload a version</h2>
              ${uploadForm(v)}`
      }
      <h2>Your extensions</h2>
      ${table(v, state.rows)}`,
  );

/** What an extension's manifest says, read only. */
const MANIFEST_NOTE =
  'To change these details, update manifest.json, rebuild the package and upload a new version.';

export const ownExtensionBody = (v: DevViewer, row: Row, error?: string, done?: string): Part => {
  const latest = row.versions[0];
  const manifest = latest?.manifest;
  return shell(
    v,
    manifest?.displayName ?? row.id,
    base(v),
    html`${notice(error)}${done === undefined ? '' : html`<p class="note">${done}</p>`}
      <p class="meta">${row.id}</p>
      <p class="note">${MANIFEST_NOTE}</p>
      ${
        manifest === undefined
          ? ''
          : html`<p>${manifest.description}</p>
              <h2>What it asks for</h2>
              ${asks(manifest)}`
      }
      <h2>Upload a new version</h2>
      ${uploadForm(v)}
      <h2>Versions</h2>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Version</th>
              <th>Status</th>
              <th>Uploaded</th>
              <th>Size</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${row.versions.map(
              (x) =>
                html`<tr>
                  <td>${x.version}</td>
                  <td>
                    ${badge(x.status)}${x.reason === null ? '' : html`<div class="meta">${x.reason}</div>`}
                  </td>
                  <td>${when(x.uploadedAt)}</td>
                  <td>${Math.ceil(x.size / 1024)} KB</td>
                  <td><a href="${base(v)}/${row.id}/${x.version}/package">download</a></td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`,
  );
};

/** Someone else's published extension: what any visitor sees. */
export const publicExtensionBody = (v: DevViewer, x: Awaited<ReturnType<Market['detail']>>): Part =>
  shell(
    v,
    x.name,
    base(v),
    html`<p class="meta">${monogram(x.name)} ${x.id} · version ${x.version} · ${rating(x)}</p>
      <p class="note">
        This is the public view of an extension published by ${x.publisher}. You can see how it
        appears in <a href="/extensions/${x.id}">the catalogue</a>.
      </p>
      <p>${x.description}</p>
      ${
        x.readme === ''
          ? ''
          : html`<h2>Read me</h2>
              <div class="prose readme">
                ${raw(userMarkdown(x.readme.replace(/^\s*# .*/, '')))}
              </div>`
      }
      <h2>What it asks for</h2>
      ${asks(x.manifest)}
      <p class="meta">Published versions: ${x.versions.join(', ')}</p>`,
  );

export const settingsBody = (
  v: DevViewer,
  publisher: string | undefined,
  error?: string,
  done?: string,
): Part =>
  shell(
    v,
    'Settings',
    `${base(v)}/settings`,
    html`${notice(error)}${done === undefined ? '' : html`<p class="note">${done}</p>`}
      <h2>Account</h2>
      <p>${v.name} · ${v.email}</p>
      <h2>Publisher name</h2>
      ${
        publisher === undefined
          ? html`<p>
                Extension ids start with it, as in <code>yourname.weather</code>. Use 2 to 39 small
                letters, digits or dashes, starting with a letter. It cannot be changed.
              </p>
              <form class="row" method="post" action="${base(v)}/publisher">
                ${csrf(v)}<input name="name" required aria-label="Publisher name" />
                <button class="primary">Take this name</button>
              </form>`
          : html`<p>You publish as <strong>${publisher}</strong>.</p>`
      }
      <h2>Delete this account</h2>
      <p>
        This removes your sign-in. Your publisher name stays taken, and the extensions you published
        stay in the catalogue until an admin takes them down.
      </p>
      <form class="row" method="post" action="${base(v)}/delete">
        ${csrf(v)}
        <input
          name="confirm"
          placeholder="Type delete"
          aria-label="Type delete to confirm"
          required
        />
        <button>Delete my account</button>
      </form>`,
  );

export const tokensBody = (v: DevViewer, token?: string, error?: string): Part =>
  shell(
    v,
    'Access tokens',
    `${base(v)}/access-tokens`,
    html`${notice(error)}
      <p class="note">
        Named tokens with their own limits, for building and publishing from automatic systems, are
        coming later. Until then you can make one publishing token for the command line.
      </p>
      ${
        token === undefined
          ? ''
          : html`<p>Copy this now; it is not shown again.</p>
              <pre>kalends login --token ${token}</pre>`
      }
      <form method="post" action="${base(v)}/access-tokens">
        ${csrf(v)}<button class="primary">Make a new publishing token</button>
      </form>
      <p class="meta">A new token ends the previous one.</p>`,
  );

export const trustedBody = (v: DevViewer): Part =>
  shell(
    v,
    'Trusted publishers',
    `${base(v)}/trusted-publishers`,
    html`<p class="note">
      Coming later: trusted publishers will let new versions from your own build system be approved
      automatically. Every upload is reviewed by an admin until then.
    </p>`,
  );

export const notFoundBody = (v: DevViewer): Part =>
  shell(v, 'Not found', base(v), html`<p>There is nothing at this address.</p>`);
