import type { IanaZone, Instant, Item, ItemId, Occurrence, PlainDate } from '@kalends/core';
import { describe, expect, it } from 'vitest';
import { at } from './fixtures.js';
import { toCalendarEntry } from './model.js';

const NY = 'America/New_York' as IanaZone;
const I = (s: string): Instant => s as Instant;

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item-1' as ItemId,
    ownerScope: { type: 'user', id: 'u' },
    directoryId: null,
    title: 'Dentist',
    semanticType: 'event',
    temporal: {
      shape: 'interval',
      start: I('2026-03-11T02:00:00Z'),
      startZone: NY,
      end: I('2026-03-11T06:00:00Z'),
      endZone: NY,
    },
    availability: 'busy',
    priority: 2,
    status: 'planned',
    tags: [],
    createdBy: { type: 'user', id: 'u' },
    source: { kind: 'personal' },
    managedBy: null,
    syncMode: 'none',
    metadata: {},
    revision: 0,
    createdAt: I('2026-01-01T00:00:00Z'),
    updatedAt: I('2026-01-01T00:00:00Z'),
    ...overrides,
  } as Item;
}

describe('toCalendarEntry', () => {
  it('maps a timed item into the viewer zone with an exclusive end date', () => {
    // 22:00–02:00 in New York: touches 10 and 11 March.
    const e = toCalendarEntry(item(), NY, { directory: 'Health' });
    expect(e).toMatchObject({
      id: 'item-1',
      title: 'Dentist',
      kind: 'timed',
      startMs: at('2026-03-10T22:00', NY),
      startDate: '2026-03-10',
      endDate: '2026-03-12',
      directory: 'Health',
      isRecurring: false,
      tentative: false,
    });
    // The same instants seen from UTC fall on one day.
    expect(toCalendarEntry(item(), 'UTC' as IanaZone)).toMatchObject({
      startDate: '2026-03-11',
      endDate: '2026-03-12',
    });
  });

  it('takes cues from status, availability and priority; extras win', () => {
    const e = toCalendarEntry(
      item({ availability: 'tentative', status: 'cancelled', priority: 4 }),
      NY,
    );
    expect(e).toMatchObject({ tentative: true, cancelled: true, completed: false, priority: 4 });
    expect(toCalendarEntry(item({ status: 'completed' }), NY, { completed: false }).completed).toBe(
      false,
    );
  });

  it('moments are zero-length; calendar periods are all-day', () => {
    const m = toCalendarEntry(
      item({ temporal: { shape: 'moment', at: I('2026-03-10T21:00:00Z'), zone: NY } }),
      NY,
    );
    expect(m).toMatchObject({ kind: 'timed', startDate: '2026-03-10', endDate: '2026-03-11' });
    expect(m.endMs).toBe(m.startMs);
    const p = toCalendarEntry(
      item({
        temporal: {
          shape: 'calendar_period',
          startDate: '2026-03-10' as PlainDate,
          endDate: '2026-03-13' as PlainDate,
          granularity: 'day',
        },
      }),
      NY,
    );
    expect(p).toMatchObject({ kind: 'allDay', startDate: '2026-03-10', endDate: '2026-03-13' });
  });

  it('occurrences get a series-scoped id and the recurring cue', () => {
    const occurrence: Occurrence = {
      seriesId: 'series-1' as ItemId,
      recurrenceId: I('2026-03-11T02:00:00Z'),
      item: item(),
      isException: false,
    };
    expect(toCalendarEntry(occurrence, NY)).toMatchObject({
      id: 'series-1@2026-03-11T02:00:00Z',
      isRecurring: true,
    });
  });
});
