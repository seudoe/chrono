import type { IanaZone, PlainDate } from '@synqroy/core';
import { describe, expect, it } from 'vitest';
import { allDay, timed } from './fixtures.js';
import { scheduleRows } from './schedule.js';

const NY = 'America/New_York' as IanaZone;

describe('scheduleRows', () => {
  const entries = [
    timed('late', '2026-03-10T16:00', '2026-03-10T17:00', NY),
    timed('early', '2026-03-10T09:00', '2026-03-10T09:30', NY),
    allDay('trip', '2026-03-09', '2026-03-12'),
    timed('night', '2026-03-12T22:00', '2026-03-13T02:00', NY),
  ];

  it('groups by day, all-day first then by time, multi-day entries on each day', () => {
    const keys = scheduleRows(entries, '2026-03-10' as PlainDate, 4, false).map((r) => r.key);
    expect(keys).toEqual([
      'd:2026-03-10',
      'e:trip@2026-03-10',
      'e:early@2026-03-10',
      'e:late@2026-03-10',
      'd:2026-03-11',
      'e:trip@2026-03-11',
      'd:2026-03-12',
      'e:night@2026-03-12',
      'd:2026-03-13',
      'e:night@2026-03-13',
    ]);
  });

  it('shows empty days only when asked', () => {
    const rows = scheduleRows([], '2026-03-10' as PlainDate, 2, true);
    expect(rows.map((r) => r.kind)).toEqual(['day', 'empty', 'day', 'empty']);
    expect(scheduleRows([], '2026-03-10' as PlainDate, 2, false)).toEqual([]);
  });
});
