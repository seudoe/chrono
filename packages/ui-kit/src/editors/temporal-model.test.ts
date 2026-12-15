import {
  instantFromEpochMs,
  type IanaZone,
  type Instant,
  type ItemTemporal,
  type PlainDate,
} from '@kalends/core';
import { describe, expect, it } from 'vitest';
import {
  convertShape,
  joinLocal,
  shiftInstant,
  splitInstant,
  temporalIssues,
} from './temporal-model.js';

const NY = 'America/New_York' as IanaZone;
const UTC = 'UTC' as IanaZone;
const at = (iso: string): Instant => instantFromEpochMs(Date.parse(iso));
const d = (s: string): PlainDate => s as PlainDate;

describe('splitInstant / joinLocal', () => {
  it('round-trips a local time', () => {
    const j = joinLocal(d('2026-05-04'), '10:30', NY);
    expect(j?.adjustedTime).toBeUndefined();
    expect(j && splitInstant(j.instant, NY)).toEqual({ date: '2026-05-04', time: '10:30' });
  });

  it('moves a DST-gap time forward and reports it', () => {
    const j = joinLocal(d('2026-03-08'), '02:30', NY);
    expect(j?.adjustedTime).toBe('03:30');
  });

  it('returns null for unusable input', () => {
    expect(joinLocal(d('2026-05-04'), '25:99', NY)).toBeNull();
  });
});

describe('convertShape', () => {
  const moment: ItemTemporal = { shape: 'moment', at: at('2026-05-04T14:00:00Z'), zone: UTC };
  const interval: ItemTemporal = {
    shape: 'interval',
    start: at('2026-05-04T14:00:00Z'),
    startZone: UTC,
    end: at('2026-05-06T10:00:00Z'),
    endZone: UTC,
  };
  const period: ItemTemporal = {
    shape: 'calendar_period',
    startDate: d('2026-05-04'),
    endDate: d('2026-05-06'),
    granularity: 'day',
  };

  it('keeps the same shape untouched', () => {
    expect(convertShape(moment, 'moment', UTC)).toBe(moment);
  });

  it('moment to interval adds an hour; interval to moment keeps the start', () => {
    expect(convertShape(moment, 'interval', UTC)).toMatchObject({
      shape: 'interval',
      start: at('2026-05-04T14:00:00Z'),
      end: shiftInstant(at('2026-05-04T14:00:00Z'), 3_600_000),
      endZone: UTC,
    });
    expect(convertShape(interval, 'moment', UTC)).toEqual({
      shape: 'moment',
      at: at('2026-05-04T14:00:00Z'),
      zone: UTC,
    });
  });

  it('timed to period covers one day, or every day the interval touches', () => {
    expect(convertShape(moment, 'calendar_period', UTC)).toEqual({
      shape: 'calendar_period',
      startDate: '2026-05-04',
      endDate: '2026-05-05',
      granularity: 'day',
    });
    expect(convertShape(interval, 'calendar_period', UTC)).toMatchObject({ endDate: '2026-05-07' });
  });

  it('period becomes timed at 09:00 in the zone', () => {
    const m = convertShape(period, 'moment', NY);
    expect(m.shape === 'moment' && splitInstant(m.at, NY)).toEqual({
      date: '2026-05-04',
      time: '09:00',
    });
    const i = convertShape(period, 'interval', NY);
    expect(i.shape === 'interval' && splitInstant(i.end, NY).time).toBe('10:00');
  });
});

describe('temporalIssues', () => {
  const start = at('2026-05-04T14:00:00Z');
  it('is empty for a valid value', () => {
    expect(temporalIssues({ shape: 'moment', at: start, zone: UTC })).toEqual([]);
  });

  it('flags zero-length and reversed ranges on the end field', () => {
    const base = { shape: 'interval', start, startZone: UTC, endZone: UTC } as const;
    expect(temporalIssues({ ...base, end: start })).toEqual([
      { field: 'end', key: 'zeroDuration' },
    ]);
    expect(temporalIssues({ ...base, end: shiftInstant(start, -60_000) })).toEqual([
      { field: 'end', key: 'endBeforeStart' },
    ]);
  });

  it('reports other schema failures as invalid', () => {
    const bad = { shape: 'moment', at: start, zone: 'Not/AZone' } as unknown as ItemTemporal;
    expect(temporalIssues(bad)[0]).toMatchObject({ field: 'value', key: 'invalid' });
  });
});
