import type { IanaZone, PlainDate } from '@synqroy/core';
import { describe, expect, it } from 'vitest';
import { allDay, timed } from '../fixtures.js';
import { layoutAllDayLane } from './all-day.js';
import { dayFrame } from './day.js';
import { layoutTimedEvents } from './timed.js';

const NY = 'America/New_York' as IanaZone;
const DAY = '2026-03-10' as PlainDate;
const byId = <T extends { readonly entry: { readonly id: string } }>(segments: readonly T[]) =>
  Object.fromEntries(segments.map((s) => [s.entry.id, s])) as Partial<Record<string, T>>;

describe('dayFrame', () => {
  it('positions by wall clock on DST days', () => {
    // 8 March 2026: New York springs forward at 02:00 (23-hour day).
    const f = dayFrame('2026-03-08' as PlainDate, NY);
    expect(f.endMs - f.startMs).toBe(23 * 3_600_000);
    expect(f.wallMinute(timed('x', '2026-03-08T10:00', '2026-03-08T11:00', NY).startMs)).toBe(600);
    const fall = dayFrame('2026-11-01' as PlainDate, NY);
    expect(fall.endMs - fall.startMs).toBe(25 * 3_600_000);
    expect(fall.wallMinute(timed('y', '2026-11-01T22:00', '2026-11-01T23:00', NY).startMs)).toBe(
      1320,
    );
  });
});

describe('layoutTimedEvents', () => {
  it('gives non-overlapping events the full width', () => {
    const { segments } = layoutTimedEvents(
      [
        timed('a', `${DAY}T09:00`, `${DAY}T10:00`, NY),
        timed('b', `${DAY}T10:00`, `${DAY}T11:00`, NY),
      ],
      DAY,
      NY,
    );
    expect(segments.map((s) => [s.entry.id, s.column, s.span, s.columns])).toEqual([
      ['a', 0, 1, 1],
      ['b', 0, 1, 1],
    ]);
    expect(segments[0]?.startMinute).toBe(540);
  });

  it('packs overlaps into columns and expands into free columns', () => {
    // a 9–12 | b 9–10 | c 10–11 | d 11–12: a in col 0, b/c/d share col 1.
    // e 12–13 overlaps nothing → own cluster, full width.
    const s = byId(
      layoutTimedEvents(
        [
          timed('a', `${DAY}T09:00`, `${DAY}T12:00`, NY),
          timed('b', `${DAY}T09:00`, `${DAY}T10:00`, NY),
          timed('c', `${DAY}T10:00`, `${DAY}T11:00`, NY),
          timed('d', `${DAY}T11:00`, `${DAY}T12:00`, NY),
          timed('e', `${DAY}T12:00`, `${DAY}T13:00`, NY),
        ],
        DAY,
        NY,
      ).segments,
    );
    expect([s.a?.column, s.b?.column, s.c?.column, s.d?.column]).toEqual([0, 1, 1, 1]);
    expect(s.a?.columns).toBe(2);
    expect(s.e).toMatchObject({ column: 0, span: 1, columns: 1 });
  });

  it('expands a later column across free columns', () => {
    // a 9–10, b 9–11, c 9–10, d 10–11 → d lands in col 0 and expands over col 2 (c ended).
    const s = byId(
      layoutTimedEvents(
        [
          timed('b', `${DAY}T09:00`, `${DAY}T11:00`, NY),
          timed('a', `${DAY}T09:00`, `${DAY}T10:00`, NY),
          timed('c', `${DAY}T09:00`, `${DAY}T10:00`, NY),
          timed('d', `${DAY}T10:00`, `${DAY}T11:00`, NY),
        ],
        DAY,
        NY,
      ).segments,
    );
    expect(s.b).toMatchObject({ column: 0, span: 1, columns: 3 });
    expect(s.d).toMatchObject({ column: 1, span: 2 });
  });

  it('folds columns beyond the readable maximum into "+N more"', () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      timed(`e${String(i)}`, `${DAY}T09:00`, `${DAY}T10:00`, NY),
    );
    const { segments, overflow } = layoutTimedEvents(many, DAY, NY, { maxColumns: 4 });
    expect(segments).toHaveLength(3);
    expect(overflow).toHaveLength(1);
    expect(overflow[0]).toMatchObject({ column: 3, columns: 4, startMinute: 540, endMinute: 600 });
    expect(overflow[0]?.entries).toHaveLength(3);
  });

  it('splits entries over midnight with continuation markers', () => {
    const night = timed('n', '2026-03-09T22:00', `${DAY}T02:00`, NY);
    const [today] = layoutTimedEvents([night], DAY, NY).segments;
    expect(today).toMatchObject({
      startMinute: 0,
      endMinute: 120,
      continuesBefore: true,
      continuesAfter: false,
    });
    const [yesterday] = layoutTimedEvents([night], '2026-03-09' as PlainDate, NY).segments;
    expect(yesterday).toMatchObject({ startMinute: 1320, endMinute: 1440, continuesAfter: true });
  });

  it('gives moments and very short items a minimum height, kept inside the day', () => {
    const due = timed('due', `${DAY}T23:59`, `${DAY}T23:59`, NY, { type: 'deadline' });
    const [seg] = layoutTimedEvents([due], DAY, NY, { minMinutes: 20 }).segments;
    expect(seg).toMatchObject({ startMinute: 1420, endMinute: 1440 });
  });

  it('places by instants in the viewer zone', () => {
    const tokyo = timed('t', '2026-03-10T23:00', '2026-03-11T00:00', 'Asia/Tokyo' as IanaZone);
    const [seg] = layoutTimedEvents([tokyo], DAY, NY).segments;
    expect(seg?.startMinute).toBe(600); // 23:00 Tokyo = 10:00 New York (EDT, after 8 March)
  });

  it('ignores all-day entries and other days', () => {
    expect(
      layoutTimedEvents(
        [allDay('x', DAY, '2026-03-11'), timed('y', '2026-03-11T09:00', '2026-03-11T10:00', NY)],
        DAY,
        NY,
      ).segments,
    ).toEqual([]);
  });
});

describe('layoutAllDayLane', () => {
  const MON = '2026-03-09' as PlainDate;

  it('packs rows and clips with continuation flags', () => {
    const { bars, rows } = layoutAllDayLane(
      [
        allDay('trip', '2026-03-07', '2026-03-11'), // Sat–Tue, starts before Monday
        allDay('conf', '2026-03-10', '2026-03-13'), // Tue–Thu, overlaps trip on Tue
        allDay('fri', '2026-03-13', '2026-03-17'), // Fri–Mon, continues after Sunday
      ],
      MON,
      7,
    );
    expect(rows).toBe(2);
    expect(
      bars.map((b) => [
        b.entry.id,
        b.row,
        b.startColumn,
        b.endColumn,
        b.continuesBefore,
        b.continuesAfter,
      ]),
    ).toEqual([
      ['trip', 0, 0, 2, true, false],
      ['conf', 1, 1, 4, false, false],
      ['fri', 0, 4, 7, false, true],
    ]);
  });

  it('hides rows beyond the maximum per day', () => {
    const three = ['a', 'b', 'c'].map((id) => allDay(id, '2026-03-10', '2026-03-11'));
    const { bars, rows, hidden } = layoutAllDayLane(three, MON, 7, { maxRows: 2 });
    expect(rows).toBe(1);
    expect(bars).toHaveLength(1);
    expect(hidden[1]?.map((e) => e.id)).toEqual(['b', 'c']);
    expect(hidden[0]).toEqual([]);
  });
});
