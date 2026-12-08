import { describe, expect, it } from 'vitest';
import { planScopes } from './scope-model.js';

describe('planScopes', () => {
  it('offers every scope in the middle of a series', () => {
    const p = planScopes({ isFirst: false, exceptionsAfter: 2, exceptionsTotal: 3 });
    expect(p.scopes).toEqual(['this', 'following', 'all']);
    expect(p.orphans).toEqual({ this: 0, following: 2, all: 3 });
  });
  it('hides "following" on the first occurrence', () => {
    expect(planScopes({ isFirst: true, exceptionsAfter: 0, exceptionsTotal: 0 }).scopes).toEqual([
      'this',
      'all',
    ]);
  });
  it('offers only "this" when the series cannot change', () => {
    const p = planScopes({
      isFirst: false,
      exceptionsAfter: -1,
      exceptionsTotal: 1,
      canEditSeries: false,
    });
    expect(p.scopes).toEqual(['this']);
    expect(p.orphans.following).toBe(0);
  });
});
