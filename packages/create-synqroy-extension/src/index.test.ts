import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('create-synqroy-extension', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('create-synqroy-extension');
  });
});
