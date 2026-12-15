import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('_template', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@kalends/template');
  });
});
