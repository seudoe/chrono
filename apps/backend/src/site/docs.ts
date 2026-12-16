/**
 * The developer documentation, rendered from the Markdown in the repository. Only those files are
 * shown, and they are ours, so their HTML is used as it is.
 */
import { html, raw } from 'hono/html';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Marked } from 'marked';
import { PRODUCT, sitePage, type Part } from './layout.js';

interface Doc {
  readonly slug: string;
  readonly title: string;
  /** From the `docs/dev` folder. */
  readonly file: string;
}

const GROUPS: readonly { readonly title: string; readonly docs: readonly Doc[] }[] = [
  {
    title: 'Start',
    docs: [
      { slug: 'getting-started', title: 'Your first extension', file: 'getting-started.md' },
      { slug: 'concepts', title: 'Concepts', file: 'concepts.md' },
    ],
  },
  {
    title: 'Guides',
    docs: [
      { slug: 'items-and-jobs', title: 'Items and jobs', file: 'items-and-jobs.md' },
      {
        slug: 'locked-and-provided',
        title: 'Locked and provided events',
        file: 'locked-and-provided.md',
      },
      { slug: 'views', title: 'Views', file: 'views.md' },
      { slug: 'theming', title: 'Theming', file: 'theming.md' },
      { slug: 'testing', title: 'Testing', file: 'testing.md' },
      { slug: 'debugging', title: 'Debugging', file: 'debugging.md' },
      { slug: 'security', title: 'Security', file: 'security.md' },
      { slug: 'packaging', title: 'Packaging and publishing', file: 'packaging.md' },
    ],
  },
  {
    title: 'Reference',
    docs: [
      { slug: 'sdk', title: 'SDK', file: '../../packages/sdk/README.md' },
      { slug: 'methods', title: 'Methods', file: 'reference/methods.md' },
      { slug: 'capabilities', title: 'Capabilities', file: 'reference/capabilities.md' },
      { slug: 'cli', title: 'Command line', file: 'reference/cli.md' },
      { slug: 'errors', title: 'Errors', file: 'reference/errors.md' },
      { slug: 'lint-rules', title: 'Lint rules', file: 'reference/lint-rules.md' },
    ],
  },
];

const DOCS = GROUPS.flatMap((g) => g.docs);

/** The address of a file another one links to. */
const slugOfFile = (name: string): string | undefined =>
  DOCS.find((d) => d.file === name || d.file.endsWith(`/${name}`))?.slug;

const anchor = (text: string): string =>
  text
    .toLowerCase()
    .replace(/&[a-z#0-9]+;/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function render(markdown: string): { body: string; headings: { id: string; text: string }[] } {
  const headings: { id: string; text: string }[] = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const text = inner.replace(/<[^>]*>/g, '');
        const id = anchor(text);
        if (depth === 2) headings.push({ id, text });
        return `<h${String(depth)} id="${id}">${inner}</h${String(depth)}>\n`;
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (/^(https?:|#|mailto:)/.test(href)) return `<a href="${href}">${text}</a>`;
        const [path = '', hash] = href.split('#');
        const slug = slugOfFile(path.replace(/^(\.\.?\/)+/, ''));
        // A link to a file the site does not show stays as words.
        if (slug === undefined) return text;
        return `<a href="/dev/docs/${slug}${hash === undefined ? '' : `#${hash}`}">${text}</a>`;
      },
    },
  });
  const body = marked
    .parse(markdown, { async: false })
    .replaceAll('<table>', '<div class="table"><table>')
    .replaceAll('</table>', '</table></div>');
  return { body, headings };
}

/** The page of one document, or `undefined` when there is none by that name. */
export function docPage(dir: string, slug: string): Part | undefined {
  const doc = DOCS.find((d) => d.slug === slug);
  if (doc === undefined) return undefined;
  let text: string;
  try {
    text = readFileSync(join(dir, doc.file), 'utf8');
  } catch {
    return undefined;
  }
  const { body, headings } = render(text.replace(/<!--[\s\S]*?-->/g, ''));
  return sitePage({
    title: `${doc.title} · ${PRODUCT} developers`,
    description: `Building ${PRODUCT} extensions: ${doc.title}.`,
    section: 'docs',
    audience: 'dev',
    body: html`<div class="wrap docs">
      <aside aria-label="Documentation">
        ${GROUPS.map(
          (g) =>
            html`<h2>${g.title}</h2>
              ${g.docs.map(
                (d) =>
                  html`<a
                    href="/dev/docs/${d.slug}"
                    ${d.slug === slug ? raw('aria-current="page"') : ''}
                    >${d.title}</a
                  >`,
              )}`,
        )}
      </aside>
      <article class="prose">${raw(body)}</article>
      <aside class="toc" aria-label="On this page">
        ${
          headings.length === 0
            ? ''
            : html`<h2>On this page</h2>
                ${headings.map((h) => html`<a href="#${h.id}">${raw(h.text)}</a>`)}`
        }
      </aside>
    </div>`,
  });
}
