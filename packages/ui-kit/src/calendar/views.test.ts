import type { PlainDate } from '@synqroy/core';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '../i18n/translator.js';
import { dateGridTarget, logicalArrow, rangeTitle, stepDate, visibleRange } from './views.js';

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

describe('date-grid keys', () => {
  it('moves by day, week, month and year, and to week edges', () => {
    const date = d('2026-01-31');
    expect(dateGridTarget(date, 'ArrowRight', false, 1)).toBe('2026-02-01');
    expect(dateGridTarget(date, 'ArrowUp', false, 1)).toBe('2026-01-24');
    expect(dateGridTarget(date, 'PageDown', false, 1)).toBe('2026-02-28');
    expect(dateGridTarget(date, 'PageUp', true, 1)).toBe('2025-01-31');
    // 31 Jan 2026 is a Saturday.
    expect(dateGridTarget(date, 'Home', false, 1)).toBe('2026-01-26');
    expect(dateGridTarget(date, 'End', false, 7)).toBe('2026-01-31');
    expect(dateGridTarget(date, 'Tab', false, 1)).toBeUndefined();
    expect(logicalArrow('ArrowLeft', true)).toBe('ArrowRight');
  });
});

describe('remaining view branches', () => {
  it('covers day, schedule and step units', () => {
    expect(visibleRange('day', d('2026-03-10'), 1)).toEqual({ start: '2026-03-10', days: 1 });
    expect(visibleRange('schedule', d('2026-03-10'), 1)).toEqual({ start: '2026-03-10', days: 30 });
    expect(visibleRange('year', d('2026-06-01'), 1).days).toBe(365);
    expect(visibleRange('year', d('2100-06-01'), 1).days).toBe(365);
    expect(visibleRange('year', d('2000-06-01'), 1).days).toBe(366);
    expect(stepDate('day', d('2026-03-10'), -1)).toBe('2026-03-09');
    expect(stepDate('week', d('2026-03-10'), 1)).toBe('2026-03-17');
    expect(stepDate('schedule', d('2026-03-10'), -1)).toBe('2026-03-03');
  });

  it('titles the year and n-day views; arrows and keys', () => {
    const ctx = { locale: 'en-GB' };
    expect(rangeTitle('year', d('2026-03-10'), 1, ctx, t)).toBe('2026');
    expect(plain(rangeTitle('nday', d('2026-03-10'), 1, ctx, t, 3))).toBe('10 – 12 Mar 2026');
    expect(logicalArrow('ArrowRight', true)).toBe('ArrowLeft');
    expect(logicalArrow('ArrowUp', true)).toBe('ArrowUp');
    expect(logicalArrow('ArrowLeft', false)).toBe('ArrowLeft');
    const date = d('2026-01-31');
    expect(dateGridTarget(date, 'ArrowLeft', false, 1)).toBe('2026-01-30');
    expect(dateGridTarget(date, 'ArrowDown', false, 1)).toBe('2026-02-07');
    expect(dateGridTarget(date, 'PageUp', false, 1)).toBe('2025-12-31');
    expect(dateGridTarget(date, 'PageDown', true, 1)).toBe('2027-01-31');
  });
});
