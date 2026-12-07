import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('create-chrono-extension', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('create-chrono-extension');
  });
});
