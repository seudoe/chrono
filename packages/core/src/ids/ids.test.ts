import { describe, expect, it } from 'vitest';
import { isUuidV7 } from './ids.js';

describe('isUuidV7', () => {
  it('accepts lowercase v7 UUIDs', () => {
    expect(isUuidV7('0193a5b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b')).toBe(true);
  });

  it.each([
    ['v4', '0193a5b4-7c1e-4d2a-9f3b-2c4d5e6f7a8b'],
    ['bad variant', '0193a5b4-7c1e-7d2a-cf3b-2c4d5e6f7a8b'],
    ['uppercase', '0193A5B4-7C1E-7D2A-9F3B-2C4D5E6F7A8B'],
    ['empty', ''],
  ])('rejects %s', (_label, value) => {
    expect(isUuidV7(value)).toBe(false);
  });
});
