/**
 * The marketplace website: plain pages and forms that run no script. Everything a publisher or a
 * reviewer wrote goes through `html`, which shows it as text.
 */
import { html } from 'hono/html';
import { CAPABILITY_INFO, type Capability, type Manifest } from '@chrono/protocol';
import {
  MAX_REVIEW,
  type Listing,
  type Market,
  type Sort,
  type Version,
} from '../market/market.js';

type Part = ReturnType<typeof html>;

export interface Viewer {
  readonly userId: string;
  readonly email: string;
  readonly isAdmin: boolean;
  /** Listed as an admin, but the address is not proved yet. */
  readonly needsProof: boolean;
  /** Goes in every form, so only this site's pages can submit it. */
  readonly csrf: string;
}

const STYLE = `
body { font: 15px/1.5 system-ui, sans-serif; max-width: 52rem; margin: 0 auto; padding: 0 1rem 4rem; }
nav { display: flex; gap: 1rem; align-items: center; padding: 1rem 0; flex-wrap: wrap; }
nav .grow { flex: 1; }
a { color: inherit; }
input, select, textarea, button { font: inherit; padding: 0.4rem 0.6rem; }
textarea { width: 100%; box-sizing: border-box; }
form.row { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
article { border: 1px solid #8885; border-radius: 8px; padding: 0.75rem 1rem; margin: 0.75rem 0; }
article h2, article h3 { margin: 0 0 0.25rem; }
pre { white-space: pre-wrap; background: #8881; border-radius: 6px; padding: 0.75rem; }
.meta { opacity: 0.75; font-size: 0.9em; }
.error { color: #b00020; }
.new { font-weight: 600; }
@media (prefers-color-scheme: dark) {
  body { background: #141414; color: #eee; }
  .error { color: #ff8a8a; }
}`;

export const layout = (viewer: Viewer | undefined, title: string, content: unknown): Part =>
  html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Chrono extensions</title>
        <style>
          ${STYLE}
        </style>
      </head>
      <body>
        <nav>
          <a href="/store"><strong>Chrono extensions</strong></a>
          <a href="/store/publish">Publish</a>
          ${viewer?.isAdmin === true ? html`<a href="/store/admin">Approvals</a>` : ''}
          <span class="grow"></span>
          ${
            viewer === undefined
              ? html`<a href="/store/signin">Sign in</a>`
              : html`<span class="meta">${viewer.email}</span>
                  <form method="post" action="/store/signout">
                    ${csrfField(viewer)}<button>Sign out</button>
                  </form>`
          }
        </nav>
        <h1>${title}</h1>
        ${content}
      </body>
    </html>`;

const csrfField = (viewer: Viewer): Part =>
  html`<input type="hidden" name="csrf" value="${viewer.csrf}" />`;

export const notice = (message: string | undefined): Part | string =>
  message === undefined ? '' : html`<p class="error" role="alert">${message}</p>`;

const rating = (x: { rating: number | null; reviews: number; installs: number }): string => {
  const stars = x.rating === null ? 'No ratings' : `★ ${String(x.rating)} (${String(x.reviews)})`;
  return `${stars} · ${String(x.installs)} installs`;
};

const SORTS: readonly [Sort, string][] = [
  ['relevance', 'Best match'],
  ['installs', 'Most installed'],
  ['rating', 'Top rated'],
  ['newest', 'Newest'],
];

export const listPage = (
  viewer: Viewer | undefined,
  found: readonly Listing[],
  categories: readonly string[],
  query: { q: string; category: string; sort: Sort },
): Part =>
  layout(
    viewer,
    'Browse',
    html`<form class="row" method="get" action="/store">
        <input name="q" value="${query.q}" placeholder="Search" aria-label="Search" />
        <select name="category" aria-label="Category">
          <option value="">All categories</option>
          ${categories.map(
            (c) =>
              html`<option value="${c}" ${c === query.category ? 'selected' : ''}>${c}</option>`,
          )}
        </select>
        <select name="sort" aria-label="Order">
          ${SORTS.map(
            ([value, label]) =>
              html`<option value="${value}" ${value === query.sort ? 'selected' : ''}>
                ${label}
              </option>`,
          )}
        </select>
        <button>Search</button>
      </form>
      ${found.length === 0 ? html`<p>Nothing published matches.</p>` : ''}
      ${found.map(
        (x) =>
          html`<article>
            <h2><a href="/store/x/${x.id}">${x.name}</a></h2>
            <div class="meta">${x.publisher} · ${x.version} · ${rating(x)}</div>
            <div>${x.description}</div>
          </article>`,
      )}`,
  );

/** What a package may do, marking what the compared version could not. */
function asks(m: Manifest, before?: Manifest): Part {
  const had = new Set<string>(
    before === undefined
      ? []
      : [
          ...before.capabilities.required,
          ...before.capabilities.optional,
          ...before.network.origins,
          ...(before.sharedData ?? []).map((s) => s.url),
        ],
  );
  const mark = (value: string): string => (before !== undefined && !had.has(value) ? 'new' : '');
  const capability = (c: Capability, optional: boolean): Part =>
    html`<li class="${mark(c)}">
      ${CAPABILITY_INFO[c].title}${optional ? ' (optional)' : ''}${mark(c) === '' ? '' : ' — new'}
    </li>`;
  return html`<ul>
      ${m.capabilities.required.map((c) => capability(c, false))}
      ${m.capabilities.optional.map((c) => capability(c, true))}
    </ul>
    ${
      m.privacy.transmits.length === 0
        ? html`<p>Sends nothing to websites.</p>`
        : html`<ul>
            ${m.privacy.transmits.map(
              (t) =>
                html`<li class="${mark(t.origin)}">
                  ${t.origin}: ${t.purpose} (${t.dataCategories.join(', ')})
                </li>`,
            )}
          </ul>`
    }
    ${
      (m.sharedData ?? []).length === 0
        ? ''
        : html`<p>Fetched by this server for everyone:</p>
            <ul>
              ${(m.sharedData ?? []).map(
                (s) =>
                  html`<li class="${mark(s.url)}">
                    ${s.url} every ${s.maxAgeMinutes} minutes${mark(s.url) === '' ? '' : ' — new'}
                  </li>`,
              )}
            </ul>`
    }`;
}

export const extensionPage = (
  viewer: Viewer | undefined,
  x: ReturnType<Market['detail']>,
  error?: string,
): Part => {
  const mine = x.reviewList.find((r) => r.mine);
  return layout(
    viewer,
    x.name,
    html`<p class="meta">${x.id} · version ${x.version} · ${rating(x)}</p>
      <p>${x.description}</p>
      <p>To install it, open Chrono, go to Extensions and choose Explore.</p>
      ${notice(error)}
      <h2>What it asks for</h2>
      ${asks(x.manifest)}
      ${
        x.readme === ''
          ? ''
          : html`<h2>Read me</h2>
              <pre>${x.readme}</pre>`
      }
      ${
        x.changelog === ''
          ? ''
          : html`<h2>Changes</h2>
              <pre>${x.changelog}</pre>`
      }
      <p class="meta">Published versions: ${x.versions.join(', ')}</p>
      <h2>Reviews</h2>
      ${
        viewer === undefined
          ? html`<p><a href="/store/signin">Sign in</a> to write one.</p>`
          : x.own
            ? ''
            : html`<form method="post" action="/store/x/${x.id}/review">
                ${csrfField(viewer)}
                <label
                  >Stars
                  <select name="stars">
                    ${[5, 4, 3, 2, 1].map(
                      (n) =>
                        html`<option value="${n}" ${mine?.stars === n ? 'selected' : ''}>
                          ${n}
                        </option>`,
                    )}
                  </select></label
                >
                <textarea name="text" rows="3" maxlength="${MAX_REVIEW}" aria-label="Review">
${mine?.text ?? ''}</textarea>
                <button>${mine === undefined ? 'Post review' : 'Change review'}</button>
                ${
                  mine === undefined
                    ? ''
                    : html`<button formaction="/store/x/${x.id}/review/delete">Remove it</button>`
                }
              </form>`
      }
      ${x.reviewList.map(
        (r) =>
          html`<article>
            <div class="meta">${'★'.repeat(r.stars)} · ${r.author}</div>
            <div>${r.text}</div>
            ${
              viewer?.isAdmin === true
                ? html`<form method="post" action="/store/admin/review">
                    ${csrfField(viewer)}<input type="hidden" name="id" value="${x.id}" />
                    <input type="hidden" name="key" value="${r.key}" />
                    <button>Remove as admin</button>
                  </form>`
                : ''
            }
          </article>`,
      )}`,
  );
};

export const publishPage = (
  viewer: Viewer,
  state: {
    readonly publisher: string | undefined;
    readonly versions: readonly Version[];
    readonly error?: string | undefined;
    readonly done?: string | undefined;
    /** Shown once, right after it is made. */
    readonly token?: string | undefined;
  },
): Part =>
  layout(
    viewer,
    'Publish',
    html`${notice(state.error)} ${state.done === undefined ? '' : html`<p>${state.done}</p>`}
    ${
      state.publisher === undefined
        ? html`<p>
              Choose your publisher name. Extension ids start with it, as in
              <code>yourname.weather</code>. It cannot be changed.
            </p>
            <form class="row" method="post" action="/store/publish/name">
              ${csrfField(viewer)}<input name="name" required aria-label="Publisher name" />
              <button>Take this name</button>
            </form>`
        : html`<p>You publish as <strong>${state.publisher}</strong>.</p>
            <h2>Upload a version</h2>
            <form
              class="row"
              method="post"
              action="/store/publish/upload"
              enctype="multipart/form-data"
            >
              ${csrfField(viewer)}<input
                type="file"
                name="package"
                accept=".chx"
                required
                aria-label="Package"
              />
              <button>Upload</button>
            </form>
            <p class="meta">Make the file with <code>chrono package</code>.</p>
            <h2>Your versions</h2>
            ${state.versions.length === 0 ? html`<p>None yet.</p>` : ''}
            <ul>
              ${state.versions.map(
                (v) =>
                  html`<li>
                    ${v.id} ${v.version}: ${v.status}${v.reason === null ? '' : ` — ${v.reason}`}
                  </li>`,
              )}
            </ul>
            <h2>Command line</h2>
            ${
              state.token === undefined
                ? ''
                : html`<p>Copy this now; it is not shown again.</p>
                    <pre>chrono login --token ${state.token}</pre>`
            }
            <form method="post" action="/store/publish/token">
              ${csrfField(viewer)}<button>Make a new publishing token</button>
            </form>
            <p class="meta">A new token ends the previous one.</p>`
    }`,
  );

const reasonForm = (viewer: Viewer, action: string, v: { id: string; version: string }): Part =>
  html`<form class="row" method="post" action="/store/admin/${action}">
    ${csrfField(viewer)}<input type="hidden" name="id" value="${v.id}" />
    <input type="hidden" name="version" value="${v.version}" />
    <input name="reason" placeholder="Reason" aria-label="Reason" required />
    <button>${action === 'reject' ? 'Reject' : 'Take back all versions'}</button>
  </form>`;

export const adminPage = (
  viewer: Viewer,
  waiting: readonly { version: Version; current: Version | undefined }[],
  published: readonly Listing[],
  error?: string,
): Part =>
  layout(
    viewer,
    'Approvals',
    html`${notice(error)}
      <h2>Waiting (${waiting.length})</h2>
      ${waiting.length === 0 ? html`<p>Nothing is waiting.</p>` : ''}
      ${waiting.map(
        ({ version: v, current }) =>
          html`<article>
            <h3>${v.manifest.displayName}</h3>
            <div class="meta">
              ${v.id} · ${v.version} ·
              ${current === undefined ? 'first version' : `now published: ${current.version}`} ·
              ${Math.ceil(v.size / 1024)} KB ·
              <a href="/store/package/${v.id}/${v.version}">download</a>
            </div>
            <p>${v.manifest.description}</p>
            ${asks(v.manifest, current?.manifest)}
            <form method="post" action="/store/admin/approve">
              ${csrfField(viewer)}<input type="hidden" name="id" value="${v.id}" />
              <input type="hidden" name="version" value="${v.version}" />
              <button>Approve</button>
            </form>
            ${reasonForm(viewer, 'reject', v)}
          </article>`,
      )}
      <h2>Published</h2>
      ${published.map(
        (x) =>
          html`<article>
            <h3><a href="/store/x/${x.id}">${x.name}</a></h3>
            <div class="meta">${x.id} · ${x.version} · ${rating(x)}</div>
            ${reasonForm(viewer, 'revoke', x)}
          </article>`,
      )}`,
  );
