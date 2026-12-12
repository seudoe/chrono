import { describe, expect, it } from 'vitest';
import { byDate } from './rowOrder.js';

const timed = (title: string, at: string) => ({ title, startMs: Date.parse(at), startDate: null });
const allDay = (title: string, startDate: string | null) => ({ title, startMs: null, startDate });

describe('the order of items in a directory', () => {
  it('goes by date, then time, then name', () => {
    const rows = [
      timed('later', '2026-12-20T09:00:00Z'),
      allDay('holiday', '2026-12-15'),
      allDay('undated', null),
      timed('lunch', '2026-12-15T07:00:00Z'),
      timed('Task 10', '2026-12-14T09:00:00Z'),
      timed('task 2', '2026-12-14T09:00:00Z'),
      allDay('first', '2026-12-01'),
    ];
    expect(rows.sort(byDate('UTC')).map((r) => r.title)).toEqual([
      'first',
      'task 2',
      'Task 10',
      'holiday',
      'lunch',
      'later',
      'undated',
    ]);
  });

  it('uses the day in the zone being looked at', () => {
    // 20:00 UTC on the 14th is already the 15th in Kolkata, after that day's all-day item.
    const rows = [timed('call', '2026-12-14T20:00:00Z'), allDay('holiday', '2026-12-15')];
    expect(rows.sort(byDate('Asia/Kolkata')).map((r) => r.title)).toEqual(['holiday', 'call']);
  });
});
