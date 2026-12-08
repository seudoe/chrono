import type { IanaZone, PlainDate } from '@chrono/core';
import { describe, expect, it } from 'vitest';
import { at, timed } from './fixtures.js';
import { layoutTimedEvents } from './layout/timed.js';
import { buildFocusModel, nextFocus, shiftDays, wallToMs } from './time-grid.js';

const NY = 'America/New_York' as IanaZone;
const D0 = '2026-03-07' as PlainDate;
const D1 = '2026-03-08' as PlainDate; // spring forward in New York

describe('time-grid keyboard model', () => {
  const entries = [
    timed('a', `${D0}T09:30`, `${D0}T10:30`, NY),
    timed('b', `${D0}T09:00`, `${D0}T09:20`, NY),
  ];
  const days = [layoutTimedEvents(entries, D0, NY), layoutTimedEvents([], D1, NY)];
  const model = buildFocusModel(days, []);

  it('walks a day top to bottom, items after the slot of their start hour', () => {
    const seq = model.sequences[0] ?? [];
    const i = seq.indexOf('s:0:9');
    expect(seq.slice(i, i + 4)).toEqual(['s:0:9', 'e:b@0', 'e:a@0', 's:0:10']);
    expect(seq[0]).toBe('a:0');
  });

  it('moves across days at the same hour and clamps at the edges', () => {
    expect(nextFocus(model, 'e:a@0', 'ArrowRight', false)).toBe('s:1:9');
    expect(nextFocus(model, 's:1:9', 'ArrowRight', false)).toBe('s:1:9');
    expect(nextFocus(model, 'a:1', 'ArrowLeft', false)).toBe('a:0');
    expect(nextFocus(model, 's:0:0', 'ArrowUp', false)).toBe('a:0');
    expect(nextFocus(model, 's:1:3', 'End', true)).toBe('s:1:23');
    expect(nextFocus(model, 's:1:3', 'Enter', false)).toBeUndefined();
  });
});

describe('wall-clock conversions', () => {
  it('maps wall minutes to instants, moving gap times forward', () => {
    expect(wallToMs(D1, 60, NY)).toBe(at(`${D1}T01:00`, NY));
    expect(wallToMs(D1, 150, NY)).toBe(at(`${D1}T03:30`, NY)); // 02:30 doesn't exist
    expect(wallToMs(D0, 1440, NY)).toBe(at(`${D1}T00:00`, NY));
  });

  it('day shifts keep the wall-clock time across DST', () => {
    expect(shiftDays(at(`${D0}T09:00`, NY), 1, NY)).toBe(at(`${D1}T09:00`, NY));
  });
});
