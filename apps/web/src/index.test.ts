import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('web', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@chrono/web');
  });
});
