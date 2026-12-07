import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('ui-kit', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@chrono/ui-kit');
  });
});
