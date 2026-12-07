import { describe, expect, it } from 'vitest';
import { isInstantString, isPlainDateString } from './time.js';

describe('time shape checks', () => {
  it('accepts UTC instants only', () => {
    expect(isInstantString('2026-12-05T09:30:00Z')).toBe(true);
    expect(isInstantString('2026-12-05T09:30:00.123Z')).toBe(true);
    expect(isInstantString('2026-12-05T09:30:00+05:30')).toBe(false);
    expect(isInstantString('2026-12-05')).toBe(false);
  });

  it('accepts YYYY-MM-DD dates', () => {
    expect(isPlainDateString('2026-12-05')).toBe(true);
    expect(isPlainDateString('2026-12-5')).toBe(false);
  });
});
