/**
 * The marketplace website: plain pages and forms. Everything a publisher or a reviewer wrote goes
 * through `html`, which shows it as text, or through `userMarkdown` for their read me.
 */
import { html, raw } from 'hono/html';
import { CAPABILITY_INFO, type Capability, type Manifest } from '@synqroy/protocol';
import { MAX_REVIEW, type Listing, type Market, type Sort } from '../market/market.js';
import { sitePage } from '../site/layout.js';
import { userMarkdown } from '../site/userText.js';

type Part = ReturnType<typeof html>;

export interface Viewer {
  readonly userId: string;
  readonly email: string;
  /** Goes in every form, so only this site's pages can submit it. */
  readonly csrf: string;
}

const SENDS: Record<string, string> = {
  'item.title': 'item titles',
  'item.details': 'item details',
  availability: 'when you are busy',
  settings: 'its settings',
};

/** What goes to a website, shown after its purpose; nothing is added when nothing is sent. */
function sends(categories: readonly string[]): string {
  const words = categories.flatMap((c) => SENDS[c] ?? []);
  return words.length === 0 ? '' : ` (sends ${words.join(', ')})`;
}

/** The first letter, standing in for an icon: packages have none yet. */
export const monogram = (name: string, big = false): Part =>
  html`<span class="mono ${big ? 'big' : ''}" aria-hidden="true"
    >${name.trim().charAt(0).toUpperCase()}</span
  >`;

export const layout = (
  viewer: Viewer | undefined,
  title: string,
  content: unknown,
  /** Replaces the plain page heading. */
  heading?: Part,
): Part =>
  sitePage({
    title: `${title} · Synqroy extensions`,
    section: 'extensions',
    account: viewer === undefined ? undefined : { href: '/user', label: 'Your account' },
    body: html`<div class="page">
      <div class="wrap">
        <nav class="tabs" aria-label="Extensions">
          <a href="/extensions" aria-current="page">Browse</a>
          <span class="grow"></span>
          ${
            viewer === undefined
              ? html`<a href="/user/login?next=/extensions">Log in</a>`
              : html`<span class="meta">${viewer.email}</span>
                  <form method="post" action="/extensions/sign-out">
                    ${csrfField(viewer)}<button>Sign out</button>
                  </form>`
          }
        </nav>
        ${heading ?? html`<h1 class="title">${title}</h1>`} ${content}
      </div>
    </div>`,
  });

const csrfField = (viewer: Viewer): Part =>
  html`<input type="hidden" name="csrf" value="${viewer.csrf}" />`;

export const notice = (message: string | undefined): Part | string =>
  message === undefined ? '' : html`<p class="error" role="alert">${message}</p>`;

export const rating = (x: { rating: number | null; reviews: number; installs: number }): string => {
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
    'Extensions',
    html`<p class="lede">Everything here lists what it may do before you install it.</p>
      <form class="toolbar" method="get" action="/extensions">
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
        <button class="primary">Search</button>
      </form>
      ${found.length === 0 ? html`<p class="empty">Nothing published matches.</p>` : ''}
      <div class="cards">
        ${found.map(
          (x) =>
            html`<article class="card">
              ${monogram(x.name)}
              <div>
                <h2><a href="/extensions/${x.id}">${x.name}</a></h2>
                <div class="meta">${x.publisher}</div>
              </div>
              <p class="desc">${x.description}</p>
              <div class="meta">${x.version} · ${rating(x)}</div>
            </article>`,
        )}
      </div>`,
  );

/** What a package may do, marking what the compared version could not. */
export function asks(m: Manifest, before?: Manifest): Part {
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
                  ${t.origin}: ${t.purpose}${sends(t.dataCategories)}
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
  x: Awaited<ReturnType<Market['detail']>>,
  error?: string,
): Part => {
  const mine = x.reviewList.find((r) => r.mine);
  return layout(
    viewer,
    x.name,
    html`<div class="ext">
      <div>
        <p class="lede">${x.description}</p>
        <p>To install it, open Synqroy, go to Extensions and choose Explore.</p>
        ${notice(error)}
        ${
          x.readme === ''
            ? ''
            : html`<section class="block">
                <h2>Read me</h2>
                <div class="prose readme">
                  ${raw(userMarkdown(x.readme.replace(/^\s*# .*/, '')))}
                </div>
              </section>`
        }
        ${
          x.changelog === ''
            ? ''
            : html`<section class="block">
                <h2>Changes</h2>
                <div class="prose readme">${raw(userMarkdown(x.changelog))}</div>
              </section>`
        }
        <section class="block">
          <h2>Reviews</h2>
          ${
            viewer === undefined
              ? html`<p><a href="/user/login?next=/extensions">Log in</a> to write one.</p>`
              : x.own
                ? ''
                : html`<form class="stack" method="post" action="/extensions/${x.id}/review">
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
                    <button class="primary">
                      ${mine === undefined ? 'Post review' : 'Change review'}
                    </button>
                    ${
                      mine === undefined
                        ? ''
                        : html`<button formaction="/extensions/${x.id}/review/delete">
                            Remove it
                          </button>`
                    }
                  </form>`
          }
          ${x.reviewList.map(
            (r) =>
              html`<article class="entry">
                <div class="meta">${'★'.repeat(r.stars)} · ${r.author}</div>
                <div>${r.text}</div>
              </article>`,
          )}
        </section>
      </div>
      <aside class="side">
        <h2>What it asks for</h2>
        ${asks(x.manifest)}
        <p class="meta">Published versions: ${x.versions.join(', ')}</p>
      </aside>
    </div>`,
    html`<header class="ext-head">
      ${monogram(x.name, true)}
      <div>
        <h1 class="title">${x.name}</h1>
        <div class="meta">${x.id} · version ${x.version} · ${rating(x)}</div>
      </div>
    </header>`,
  );
};
