import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('indian-holidays', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@chrono/ext-indian-holidays');
  });
});
