import { describe, expect, it } from 'vitest';
import { cx, defined } from './props.js';

describe('props helpers', () => {
  it('drops undefined values only', () => {
    expect(defined({ a: 1, b: undefined, c: null, d: '' })).toEqual({ a: 1, c: null, d: '' });
  });

  it('joins truthy class names', () => {
    expect(cx('a', false, undefined, null, '', 'b')).toBe('a b');
  });
});
