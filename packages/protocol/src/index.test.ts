import { describe, expect, it } from 'vitest';
import { ERROR_CODES, PACKAGE_NAME, isErrorCode } from './index.js';

describe('protocol', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@synqroy/protocol');
  });

  it('re-exports the stable error codes', () => {
    expect(ERROR_CODES).toContain('ACL_DENIED');
    expect(isErrorCode('REVISION_CONFLICT')).toBe(true);
  });
});
