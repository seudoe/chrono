import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('github', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@chrono/ext-github');
  });
});
