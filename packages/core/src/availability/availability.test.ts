import { describe, expect, it } from 'vitest';
import { I, KOLKATA, NY, UTCZ, interval, makeItem, moment, period } from '../../test/fixtures.js';
import { busyIntervals, findFreeSlots } from './index.js';

const W = { start: I('2026-12-07T00:00:00Z'), end: I('2026-12-08T00:00:00Z') }; // a Monday
const busyOf = (...spans: [string, string][]) =>
  spans.map(([s, e]) => ({ start: I(s), end: I(e) }));

describe('busyIntervals', () => {
  it('merges overlapping and touching intervals, sorted', () => {
    const occ = [
      makeItem({ temporal: interval('2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z') }),
      makeItem({ temporal: interval('2026-12-07T09:00:00Z', '2026-12-07T10:00:00Z') }),
      makeItem({ temporal: interval('2026-12-07T13:00:00Z', '2026-12-07T14:00:00Z') }),
      makeItem({ temporal: interval('2026-12-07T13:30:00Z', '2026-12-07T13:45:00Z') }),
    ];
    expect(busyIntervals(occ)).toEqual(
      busyOf(
        ['2026-12-07T09:00:00Z', '2026-12-07T11:00:00Z'],
        ['2026-12-07T13:00:00Z', '2026-12-07T14:00:00Z'],
      ),
    );
  });
  it('counts only busy/unavailable (tentative on request); skips moments', () => {
    const t = interval('2026-12-07T09:00:00Z', '2026-12-07T10:00:00Z');
    const occ = (a: 'free' | 'busy' | 'tentative' | 'unavailable') => [
      makeItem({ temporal: t, availability: a }),
    ];
    expect(busyIntervals(occ('free'))).toEqual([]);
    expect(busyIntervals(occ('unavailable'))).toHaveLength(1);
    expect(busyIntervals(occ('tentative'))).toEqual([]);
    expect(busyIntervals(occ('tentative'), { countTentative: true })).toHaveLength(1);
    expect(busyIntervals([makeItem({ temporal: moment('2026-12-07T09:00:00Z') })])).toEqual([]);
  });
  it('calendar periods count only when busy, in the given zone', () => {
    const p = period('2026-12-07', '2026-12-08');
    expect(busyIntervals([makeItem({ temporal: p, availability: 'free' })])).toEqual([]);
    expect(busyIntervals([makeItem({ temporal: p })], { zone: NY })).toEqual(
      busyOf(['2026-12-07T05:00:00Z', '2026-12-08T05:00:00Z']),
    );
    expect(busyIntervals([makeItem({ temporal: p })])[0]?.start).toBe('2026-12-07T00:00:00Z');
  });
});

describe('findFreeSlots', () => {
  const base = { minDurationMs: 30 * 60_000, zone: UTCZ };
  it('returns the gaps, dropping those that are too short', () => {
    const busy = busyOf(
      ['2026-12-07T09:00:00Z', '2026-12-07T10:00:00Z'],
      ['2026-12-07T10:15:00Z', '2026-12-07T12:00:00Z'],
    );
    const slots = findFreeSlots(busy, W, base);
    expect(slots).toEqual(
      busyOf(
        ['2026-12-07T00:00:00Z', '2026-12-07T09:00:00Z'],
        ['2026-12-07T12:00:00Z', '2026-12-08T00:00:00Z'],
      ),
    );
  });
  it('snaps starts up to the granularity', () => {
    const busy = busyOf(['2026-12-07T00:00:00Z', '2026-12-07T09:07:00Z']);
    const slots = findFreeSlots(busy, W, { ...base, granularityMinutes: 30 });
    expect(slots[0]?.start).toBe('2026-12-07T09:30:00Z');
  });
  it('clips busy time that starts before the window or ends after it', () => {
    const busy = busyOf(
      ['2026-12-06T20:00:00Z', '2026-12-07T08:00:00Z'],
      ['2026-12-07T20:00:00Z', '2026-12-08T05:00:00Z'],
    );
    const slots = findFreeSlots(busy, W, base);
    expect(slots).toEqual(busyOf(['2026-12-07T08:00:00Z', '2026-12-07T20:00:00Z']));
  });
  it('whole window is free with no busy time', () => {
    expect(findFreeSlots([], W, base)).toEqual(
      busyOf(['2026-12-07T00:00:00Z', '2026-12-08T00:00:00Z']),
    );
  });
  it('working hours in the zone, weekday filter, busy inside', () => {
    const w = { start: I('2026-12-04T00:00:00Z'), end: I('2026-12-08T00:00:00Z') }; // Fri..Mon
    const busy = busyOf(['2026-12-07T04:30:00Z', '2026-12-07T05:30:00Z']);
    const slots = findFreeSlots(busy, w, {
      ...base,
      zone: KOLKATA,
      workingHours: { start: '09:00', end: '12:00', days: [1, 2, 3, 4, 5] },
    });
    expect(slots).toEqual(
      busyOf(
        ['2026-12-04T03:30:00Z', '2026-12-04T06:30:00Z'],
        ['2026-12-07T03:30:00Z', '2026-12-07T04:30:00Z'],
        ['2026-12-07T05:30:00Z', '2026-12-07T06:30:00Z'],
      ),
    );
  });
  it('working hours across a Sunday (ISO 7) and the default of every day', () => {
    const w = { start: I('2026-12-06T00:00:00Z'), end: I('2026-12-07T00:00:00Z') };
    const wh = { start: '09:00', end: '10:00' };
    expect(findFreeSlots([], w, { ...base, workingHours: { ...wh, days: [7] } })).toHaveLength(1);
    expect(findFreeSlots([], w, { ...base, workingHours: { ...wh, days: [1] } })).toHaveLength(0);
    expect(findFreeSlots([], w, { ...base, workingHours: wh })).toHaveLength(1);
  });
});
