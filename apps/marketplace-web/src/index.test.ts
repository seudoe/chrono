import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('marketplace-web', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@kalends/marketplace-web');
  });
});
