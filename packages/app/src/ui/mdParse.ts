/**
 * The part of Markdown a README needs, as data. It never produces HTML: the text comes from a
 * publisher, so it is only ever rendered as text inside our own elements. Images become their alt
 * text (fetching one would tell the publisher who is reading).
 */
export type Span =
  | { readonly kind: 'text' | 'code' | 'bold' | 'italic'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

export type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly spans: readonly Span[] }
  | { readonly kind: 'paragraph' | 'quote'; readonly spans: readonly Span[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly Span[][] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'table'; readonly head: Span[][]; readonly rows: Span[][][] }
  | { readonly kind: 'rule' };

const INLINE =
  /`([^`]+)`|!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\(([^)\s]+)[^)]*\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*/g;

export function spans(text: string): Span[] {
  const out: Span[] = [];
  const push = (value: string): void => {
    if (value !== '') out.push({ kind: 'text', text: value });
  };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(at, m.index));
    at = m.index + m[0].length;
    const [, code, alt, label, href, bold, strong, italic] = m;
    if (code !== undefined) out.push({ kind: 'code', text: code });
    else if (alt !== undefined) push(alt);
    else if (label !== undefined && href !== undefined) {
      // Only web and mail addresses become links; anything else stays as its words.
      if (/^(https?:|mailto:)/i.test(href)) out.push({ kind: 'link', text: label, href });
      else push(label);
    } else if (italic !== undefined) out.push({ kind: 'italic', text: italic });
    else out.push({ kind: 'bold', text: bold ?? strong ?? '' });
  }
  push(text.slice(at));
  return out;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const BULLET = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE = /^\s*(```|~~~)/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string): Span[][] =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => spans(c.trim()));

const startsBlock = (line: string): boolean =>
  HEADING.test(line) ||
  BULLET.test(line) ||
  RULE.test(line) ||
  FENCE.test(line) ||
  line.startsWith('>');

export function parseMarkdown(source: string): Block[] {
  const lines = source
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n');
  const blocks: Block[] = [];
  let i = 0;
  const line = (): string => lines[i] ?? '';
  while (i < lines.length) {
    const first = line();
    const heading = HEADING.exec(first);
    const fence = FENCE.exec(first);
    if (first.trim() === '') i++;
    else if (fence !== null) {
      const body: string[] = [];
      for (
        i++;
        i < lines.length &&
        !line()
          .trim()
          .startsWith(fence[1] ?? '');
        i++
      )
        body.push(line());
      i++;
      blocks.push({ kind: 'code', text: body.join('\n') });
    } else if (heading !== null) {
      blocks.push({
        kind: 'heading',
        level: (heading[1] ?? '#').length,
        spans: spans(heading[2] ?? ''),
      });
      i++;
    } else if (RULE.test(first)) {
      blocks.push({ kind: 'rule' });
      i++;
    } else if (first.includes('|') && DIVIDER.test(lines[i + 1] ?? '')) {
      const head = cells(first);
      const rows: Span[][][] = [];
      for (i += 2; line().includes('|'); i++) rows.push(cells(line()));
      blocks.push({ kind: 'table', head, rows });
    } else if (BULLET.test(first)) {
      const ordered = BULLET.exec(first)?.[1] !== undefined;
      const items: string[] = [];
      for (; line().trim() !== ''; i++) {
        const item = BULLET.exec(line());
        if (item !== null) items.push(item[2] ?? '');
        else if (/^\s/.test(line())) items.push(`${items.pop() ?? ''} ${line().trim()}`);
        else break;
      }
      blocks.push({ kind: 'list', ordered, items: items.map(spans) });
    } else if (first.startsWith('>')) {
      const body: string[] = [];
      for (; line().startsWith('>'); i++) body.push(line().replace(/^>\s?/, ''));
      blocks.push({ kind: 'quote', spans: spans(body.join(' ')) });
    } else {
      const body = [first.trim()];
      for (i++; line().trim() !== '' && !startsBlock(line()); i++) body.push(line().trim());
      blocks.push({ kind: 'paragraph', spans: spans(body.join(' ')) });
    }
  }
  return blocks;
}
