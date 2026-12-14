/**
 * A publisher's Markdown, formatted. Their own HTML is shown as text, links are followed only to
 * web addresses, and pictures become their description, so nothing they wrote becomes markup.
 */
import { Marked } from 'marked';

const escape = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const marked = new Marked({
  async: false,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      return /^https?:\/\//i.test(href)
        ? `<a href="${escape(href)}" rel="nofollow noopener noreferrer">${label}</a>`
        : label;
    },
  },
});

/** Safe to put in a page as it is. */
export const userMarkdown = (text: string): string => marked.parse(text, { async: false });
