import { describe, expect, it } from 'vitest';
import { parseMarkdown, spans } from './mdParse.js';

describe('markdown', () => {
  it('reads inline code, emphasis and web links', () => {
    expect(spans('a `b` **c** *d* [e](https://x.test)').map((s) => s.kind)).toEqual([
      'text',
      'code',
      'text',
      'bold',
      'text',
      'italic',
      'text',
      'link',
    ]);
  });

  it('never makes a link of an unsafe address, and never fetches an image', () => {
    expect(spans('[x](javascript:alert(1))').every((s) => s.kind === 'text')).toBe(true);
    expect(spans('![badge](https://track.test/i.png)')).toEqual([{ kind: 'text', text: 'badge' }]);
    expect(spans('<img src=x onerror=alert(1)>')).toEqual([
      { kind: 'text', text: '<img src=x onerror=alert(1)>' },
    ]);
  });

  it('splits a README into blocks', () => {
    const blocks = parseMarkdown(
      [
        '# Title',
        '',
        'one',
        'two',
        '- a',
        '  more',
        '- b',
        '',
        '1. c',
        '> d',
        '---',
        '```ts',
        '# not a heading',
        '```',
        '| h | i |',
        '| - | - |',
        '| 1 | 2 |',
        '<!-- hidden -->',
      ].join('\r\n'),
    );
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'quote',
      'rule',
      'code',
      'table',
    ]);
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: 'a more' }], [{}]] });
    expect(blocks[3]).toMatchObject({ ordered: true });
    expect(blocks[6]).toEqual({ kind: 'code', text: '# not a heading' });
  });
});
