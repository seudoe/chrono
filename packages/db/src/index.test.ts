import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.js';

describe('db', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@kalends/db');
  });
});
