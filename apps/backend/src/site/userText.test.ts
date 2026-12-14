import { describe, expect, it } from 'vitest';
import { userMarkdown } from './userText.js';

describe('a publisher’s Markdown', () => {
  it('formats headings, lists and web links', () => {
    const out = userMarkdown('## Setup\n\n- [site](https://example.com)');
    expect(out).toContain('<h2>Setup</h2>');
    expect(out).toContain(
      '<a href="https://example.com" rel="nofollow noopener noreferrer">site</a>',
    );
  });

  it('never turns their text into markup of their own', () => {
    const out = userMarkdown(
      '<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)>\n\n' +
        '[go](javascript:alert(1)) ![<b>pic</b>](https://example.com/a.png) ' +
        '[q](https://example.com/"onmouseover="x)\n\n```<img>\n<form>\n```',
    );
    expect(out).not.toMatch(/<(script|img|form|b)\b/i);
    expect(out).not.toContain('javascript:');
    expect(out).not.toMatch(/"onmouseover="/);
  });
});
