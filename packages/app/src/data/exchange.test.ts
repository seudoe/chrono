import { describe, expect, it } from 'vitest';
import type { Item } from '@synqroy/core';
import { fold, icsText, parseDoc, toIcs } from './exchange.js';

const item = (over: Record<string, unknown>): Item =>
  ({
    id: 'i1',
    title: 'Plan, review; ship',
    description: 'line1\nline2',
    location: '',
    tags: ['a', 'b'],
    status: 'planned',
    availability: 'busy',
    temporal: {
      shape: 'interval',
      start: '2026-12-09T10:00:00Z',
      startZone: 'UTC',
      end: '2026-12-09T11:00:00Z',
      endZone: 'UTC',
    },
    ...over,
  }) as unknown as Item;

describe('ics', () => {
  it('escapes text and folds long lines at 75 octets', () => {
    expect(icsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const folded = fold(`SUMMARY:${'é'.repeat(80)}`);
    for (const l of folded.split('\r\n'))
      expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(80)}`);
  });

  it('writes timed, zoned, all-day and recurring events', () => {
    const ics = toIcs(
      [
        item({}),
        item({
          id: 'i2',
          temporal: {
            shape: 'calendar_period',
            startDate: '2026-12-10',
            endDate: '2026-12-11',
            granularity: 'day',
          },
        }),
        item({
          id: 'i3',
          temporal: { shape: 'moment', at: '2026-12-09T10:00:00Z', zone: 'Asia/Kolkata' },
          recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=3' },
        }),
      ],
      '2026-12-09T09:00:00Z',
    );
    expect(ics).toContain('DTSTART:20261209T100000Z');
    expect(ics).toContain('SUMMARY:Plan\\, review\\; ship');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261210');
    expect(ics).toContain('DTSTART;TZID=Asia/Kolkata:20261209T153000');
    expect(ics).toContain('RRULE:FREQ=DAILY;COUNT=3');
    expect(ics).toContain('CATEGORIES:a,b');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('parseDoc', () => {
  it('rejects foreign, newer and malformed documents', () => {
    expect('error' in parseDoc('nope')).toBe(true);
    expect('error' in parseDoc('{"format":"other"}')).toBe(true);
    expect(
      'error' in parseDoc('{"format":"synqroy-export","version":99,"directories":[],"items":[]}'),
    ).toBe(true);
    expect(
      'error' in parseDoc('{"format":"synqroy-export","version":1,"directories":[],"items":[]}'),
    ).toBe(false);
  });
});
