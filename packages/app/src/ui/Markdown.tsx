/** A README or change log, drawn from parsed blocks: no HTML from the publisher reaches the page. */
import { createElement, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Span } from './mdParse.js';

const code = {
  background: 'color-mix(in oklab, currentColor 10%, transparent)',
  borderRadius: 4,
} as const;
const cell = { border: '1px solid #8884', padding: '4px 8px', textAlign: 'start' } as const;

const inline = (list: readonly Span[]): ReactNode =>
  list.map((s, i) => {
    if (s.kind === 'code') {
      return (
        <code key={i} style={{ ...code, padding: '0 4px' }}>
          {s.text}
        </code>
      );
    }
    if (s.kind === 'bold') return <strong key={i}>{s.text}</strong>;
    if (s.kind === 'italic') return <em key={i}>{s.text}</em>;
    if (s.kind === 'link') {
      return (
        <a key={i} href={s.href} target="_blank" rel="noreferrer noopener">
          {s.text}
        </a>
      );
    }
    return s.text;
  });

function block(b: Block, i: number): ReactNode {
  switch (b.kind) {
    case 'heading':
      return createElement(`h${String(Math.min(6, b.level + 1))}`, { key: i }, inline(b.spans));
    case 'paragraph':
      return <p key={i}>{inline(b.spans)}</p>;
    case 'quote':
      return (
        <blockquote
          key={i}
          style={{ borderInlineStart: '3px solid #8886', paddingInlineStart: 12 }}
        >
          {inline(b.spans)}
        </blockquote>
      );
    case 'list': {
      const items = b.items.map((item, n) => <li key={n}>{inline(item)}</li>);
      return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
    }
    case 'code':
      return (
        <pre key={i} style={{ ...code, padding: 12, overflow: 'auto' }}>
          {b.text}
        </pre>
      );
    case 'table':
      return (
        <table key={i} style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {b.head.map((h, n) => (
                <th key={n} style={cell}>
                  {inline(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((row, r) => (
              <tr key={r}>
                {row.map((value, n) => (
                  <td key={n} style={cell}>
                    {inline(value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'rule':
      return <hr key={i} />;
  }
}

/** Where a link may not be followed, it is written out with its address instead. */
const unlinked = (blocks: readonly Block[]): Block[] =>
  JSON.parse(
    JSON.stringify(blocks, (_key, v: unknown) => {
      const span = v as Span | null;
      return typeof span === 'object' && span?.kind === 'link'
        ? { kind: 'text', text: `${span.text} (${span.href})` }
        : v;
    }),
  ) as Block[];

export function Markdown({
  source,
  plainLinks = false,
}: {
  readonly source: string;
  /** For text whose author should not be able to send the reader anywhere with one click. */
  readonly plainLinks?: boolean;
}): ReactNode {
  const blocks = parseMarkdown(source);
  return (
    <div style={{ overflowWrap: 'anywhere', lineHeight: 1.55 }}>
      {(plainLinks ? unlinked(blocks) : blocks).map(block)}
    </div>
  );
}
