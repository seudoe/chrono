import { describe, expect, it } from 'vitest';
import { main } from './main.js';

describe('main', () => {
  it('reports that it is not implemented yet', () => {
    let written = '';
    const code = main([], { write: (t) => (written += t) });
    expect(code).toBe(1);
    expect(written).toContain('not implemented yet');
  });
});
