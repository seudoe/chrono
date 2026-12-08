import type { PlainDate } from '@chrono/core';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '../i18n/translator.js';
import { rangeTitle, stepDate, visibleRange } from './views.js';

const d = (s: string): PlainDate => s as PlainDate;
const { t } = createTranslator('en-GB');
/** ICU uses thin and narrow no-break spaces around range dashes. */
const plain = (s: string): string => s.replace(/\s/gu, ' ');

describe('view ranges', () => {
  it('ranges keep the selected date inside', () => {
    expect(visibleRange('week', d('2026-03-10'), 1)).toEqual({ start: '2026-03-09', days: 7 });
    expect(visibleRange('week', d('2026-03-10'), 7)).toEqual({ start: '2026-03-08', days: 7 });
    expect(visibleRange('nday', d('2026-03-10'), 1, 20)).toEqual({ start: '2026-03-10', days: 14 });
    expect(visibleRange('month', d('2026-03-10'), 1)).toEqual({ start: '2026-02-23', days: 42 });
    expect(visibleRange('year', d('2028-06-01'), 1)).toEqual({ start: '2028-01-01', days: 366 });
  });

  it('steps by the view unit, clamping month ends', () => {
    expect(stepDate('month', d('2026-01-31'), 1)).toBe('2026-02-28');
    expect(stepDate('nday', d('2026-03-10'), -1, 4)).toBe('2026-03-06');
    expect(stepDate('year', d('2024-02-29'), 1)).toBe('2025-02-28');
  });

  it('titles', () => {
    const ctx = { locale: 'en-GB' };
    expect(plain(rangeTitle('day', d('2026-03-10'), 1, ctx, t))).toBe('Tuesday, 10 March 2026');
    expect(plain(rangeTitle('week', d('2026-03-10'), 1, ctx, t))).toBe('9 – 15 Mar 2026');
    expect(plain(rangeTitle('week', d('2026-03-31'), 1, ctx, t))).toBe('30 Mar – 5 Apr 2026');
    expect(plain(rangeTitle('month', d('2026-03-10'), 1, ctx, t))).toBe('March 2026');
    expect(plain(rangeTitle('schedule', d('2026-03-10'), 1, ctx, t))).toBe('From 10 Mar 2026');
  });
});
