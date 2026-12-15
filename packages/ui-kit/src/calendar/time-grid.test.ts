import type { IanaZone, PlainDate } from '@kalends/core';
import { describe, expect, it } from 'vitest';
import { allDay, at, timed } from './fixtures.js';
import { layoutAllDayLane } from './layout/all-day.js';
import { layoutTimedEvents } from './layout/timed.js';
import { buildFocusModel, nextFocus, shiftDays, snapMinute, wallToMs } from './time-grid.js';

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

describe('time-grid bars, overflow and paging', () => {
  const crowd = ['p', 'q', 'r'].map((id) => timed(id, `${D0}T14:00`, `${D0}T15:00`, NY));
  const days = [layoutTimedEvents(crowd, D0, NY, { maxColumns: 2 }), layoutTimedEvents([], D1, NY)];
  const lane = layoutAllDayLane([allDay('h', D0, D1)], D0, 2);
  const model = buildFocusModel(days, lane.bars);

  it('lists bars after the all-day cell and folds overflow into its hour', () => {
    const seq = model.sequences[0] ?? [];
    expect(seq.slice(0, 2)).toEqual(['a:0', 'b:h']);
    expect(seq.some((k) => k.startsWith('o:0:'))).toBe(true);
    expect(nextFocus(model, 'b:h', 'ArrowRight', false)).toBe('a:1');
  });

  it('pages by six hours and jumps to day edges', () => {
    expect(nextFocus(model, 's:0:3', 'PageUp', false)).toBe('s:0:0');
    expect(nextFocus(model, 's:0:20', 'PageDown', false)).toBe('s:0:23');
    expect(nextFocus(model, 'a:0', 'PageUp', false)).toBe('a:0');
    expect(nextFocus(model, 'a:0', 'PageDown', false)).toBe('s:0:6');
    expect(nextFocus(model, 's:1:9', 'Home', false)).toBe('s:1:0');
    expect(nextFocus(model, 's:1:9', 'Home', true)).toBe('s:0:0');
    expect(nextFocus(model, 's:0:9', 'End', false)).toBe('s:0:23');
    expect(nextFocus(model, 's:1:23', 'ArrowDown', false)).toBe('s:1:23');
    expect(nextFocus(model, 'missing', 'ArrowDown', false)).toBeUndefined();
  });

  it('snaps minutes to the step', () => {
    expect(snapMinute(67, 15)).toBe(60);
    expect(snapMinute(68, 15)).toBe(75);
  });
});
