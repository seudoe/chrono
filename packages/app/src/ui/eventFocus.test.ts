import { describe, expect, it } from 'vitest';
import { eventFocus, eventParam } from './eventFocus.js';

describe('event links', () => {
  it('reads the event from the address, and ignores empty or huge values', () => {
    expect(eventParam('?event=abc-123')).toBe('abc-123');
    expect(eventParam('?x=1')).toBeNull();
    expect(eventParam('?event=')).toBeNull();
    expect(eventParam(`?event=${'a'.repeat(201)}`)).toBeNull();
  });

  it('waits for the event to arrive, then names the day it is on', () => {
    const rows = [
      { id: 'a', startMs: Date.UTC(2026, 11, 24, 23, 30), startDate: null },
      { id: 'b', startMs: null, startDate: '2026-12-25' },
    ];
    expect(eventFocus(rows, 'missing', 'UTC')).toEqual({ found: false });
    expect(eventFocus(rows, 'a', 'UTC')).toEqual({ found: true, day: '2026-12-24' });
    // The same moment is already the next day further east.
    expect(eventFocus(rows, 'a', 'Asia/Kolkata')).toEqual({ found: true, day: '2026-12-25' });
    expect(eventFocus(rows, 'b', 'UTC')).toEqual({ found: true, day: '2026-12-25' });
  });
});
