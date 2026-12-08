import { describe, expect, it } from 'vitest';
import { offsetFromParts, offsetParts } from './alert-model.js';

describe('alert offsets', () => {
  it('round-trips every unit and direction', () => {
    for (const unit of ['minutes', 'hours', 'days', 'weeks'] as const) {
      for (const direction of ['before', 'after'] as const) {
        const parts = { amount: 3, unit, direction };
        expect(offsetParts(offsetFromParts(parts))).toEqual(parts);
      }
    }
  });

  it('reads the canonical forms', () => {
    expect(offsetParts('-PT15M')).toEqual({ amount: 15, unit: 'minutes', direction: 'before' });
    expect(offsetParts('P1W')).toEqual({ amount: 1, unit: 'weeks', direction: 'after' });
    expect(offsetParts('PT0S')).toEqual({ amount: 0, unit: 'minutes', direction: 'before' });
  });

  it('rejects shapes the editor cannot show', () => {
    expect(offsetParts('PT1H30M')).toBeNull();
    expect(offsetParts('P1M')).toBeNull();
    expect(offsetParts('PT30S')).toBeNull();
  });

  it('writes zero as PT0S and clamps negatives', () => {
    expect(offsetFromParts({ amount: 0, unit: 'hours', direction: 'before' })).toBe('PT0S');
    expect(offsetFromParts({ amount: -4, unit: 'days', direction: 'after' })).toBe('PT0S');
    expect(offsetFromParts({ amount: 2.7, unit: 'days', direction: 'before' })).toBe('-P2D');
  });
});
