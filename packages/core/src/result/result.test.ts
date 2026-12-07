import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  assertNever,
  domainError,
  err,
  invariant,
  isErrorCode,
  ok,
  type Result,
} from './result.js';

describe('Result', () => {
  it('wraps values and errors', () => {
    const good: Result<number> = ok(1);
    const bad: Result<number> = err(domainError('NOT_FOUND', 'missing'));
    expect(good).toEqual({ ok: true, value: 1 });
    expect(bad).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'missing' } });
  });

  it('keeps details only when given', () => {
    expect(domainError('ACL_DENIED', 'no', { itemId: 'x' })).toEqual({
      code: 'ACL_DENIED',
      message: 'no',
      details: { itemId: 'x' },
    });
    expect('details' in domainError('ACL_DENIED', 'no')).toBe(false);
  });

  it('recognises registered codes', () => {
    expect(isErrorCode('REVISION_CONFLICT')).toBe(true);
    expect(isErrorCode('NOT_A_CODE')).toBe(false);
  });

  it('has unique, stable-format codes', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of ERROR_CODES) expect(code).toMatch(/^[A-Z]+(?:_[A-Z]+)+$/);
  });
});

describe('assertNever / invariant', () => {
  it('throws on unreachable values', () => {
    expect(() => assertNever('x' as never)).toThrow('Unexpected value: "x"');
  });

  it('throws only when the condition is false', () => {
    expect(() => {
      invariant(true, 'fine');
    }).not.toThrow();
    expect(() => {
      invariant(false, 'broken');
    }).toThrow('Invariant violated: broken');
  });
});
