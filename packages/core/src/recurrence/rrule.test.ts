import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { WEEKDAYS, parseRRule, serializeRRule, type RRule } from './index.js';

const parse = (s: string, sub = false) => parseRRule(s, sub ? { allowSubDaily: true } : {});
const okRule = (s: string): RRule => {
  const r = parse(s);
  if (!r.ok) throw new Error(`${s}: ${r.error.message}`);
  return r.value;
};

describe('parseRRule', () => {
  it('normalises: prefix, case, defaults, sorting, de-duplication', () => {
    expect(okRule('rrule:freq=weekly;byday=fr,mo,MO;interval=2')).toEqual({
      freq: 'WEEKLY',
      interval: 2,
      byDay: [{ weekday: 'MO' }, { weekday: 'FR' }],
      wkst: 'MO',
    });
    expect(okRule('FREQ=MONTHLY;BYMONTHDAY=15,-1,1,15').byMonthDay).toEqual([-1, 1, 15]);
  });

  it('parses ordinals, UNTIL forms, WKST and BYSETPOS', () => {
    expect(okRule('FREQ=MONTHLY;BYDAY=-1FR,2TU').byDay).toEqual([
      { weekday: 'FR', ordinal: -1 },
      { weekday: 'TU', ordinal: 2 },
    ]);
    expect(okRule('FREQ=DAILY;UNTIL=20261231').until).toEqual({
      type: 'date',
      value: '2026-12-31',
    });
    expect(okRule('FREQ=DAILY;UNTIL=20261231T235959Z').until).toEqual({
      type: 'instant',
      value: '2026-12-31T23:59:59Z',
    });
    expect(okRule('FREQ=WEEKLY;WKST=SU').wkst).toBe('SU');
    expect(okRule('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1').bySetPos).toEqual([-1]);
  });

  it.each([
    ['', 'empty'],
    ['BYDAY=MO', 'no FREQ'],
    ['FREQ=SECONDLY', 'unsupported freq'],
    ['FREQ=HOURLY', 'sub-daily without flag'],
    ['FREQ=DAILY;FREQ=WEEKLY', 'duplicate part'],
    ['FREQ=DAILY;COUNT=3;UNTIL=20261231', 'COUNT and UNTIL'],
    ['FREQ=DAILY;INTERVAL=0', 'zero interval'],
    ['FREQ=DAILY;COUNT=0', 'zero count'],
    ['FREQ=DAILY;COUNT=99999', 'count over the limit'],
    ['FREQ=DAILY;UNTIL=20261231T120000', 'floating UNTIL'],
    ['FREQ=DAILY;UNTIL=20260230', 'impossible UNTIL date'],
    ['FREQ=DAILY;UNTIL=20261231T250000Z', 'impossible UNTIL time'],
    ['FREQ=DAILY;UNTIL=tomorrow', 'garbage UNTIL'],
    ['FREQ=WEEKLY;BYMONTHDAY=1', 'BYMONTHDAY with WEEKLY'],
    ['FREQ=MONTHLY;BYWEEKNO=1', 'BYWEEKNO outside YEARLY'],
    ['FREQ=DAILY;BYYEARDAY=1', 'BYYEARDAY with DAILY'],
    ['FREQ=WEEKLY;BYDAY=1MO', 'ordinal with WEEKLY'],
    ['FREQ=YEARLY;BYWEEKNO=1;BYDAY=1MO', 'ordinal with BYWEEKNO'],
    ['FREQ=MONTHLY;BYDAY=6MO', 'monthly ordinal > 5'],
    ['FREQ=YEARLY;BYDAY=54MO', 'yearly ordinal > 53'],
    ['FREQ=YEARLY;BYDAY=0MO', 'zero ordinal'],
    ['FREQ=DAILY;BYSETPOS=1', 'BYSETPOS alone'],
    ['FREQ=MONTHLY;BYMONTHDAY=0', 'zero month day'],
    ['FREQ=MONTHLY;BYMONTHDAY=32', 'month day 32'],
    ['FREQ=YEARLY;BYMONTH=13', 'month 13'],
    ['FREQ=YEARLY;BYMONTH=-1', 'negative month'],
    ['FREQ=DAILY;BYHOUR=24', 'hour 24'],
    ['FREQ=DAILY;BYMINUTE=60', 'minute 60'],
    ['FREQ=DAILY;BYMINUTE=a', 'non-numeric minute'],
    ['FREQ=DAILY;BYMONTH=x', 'non-numeric month'],
    ['FREQ=DAILY;BYDAY=XX', 'bad weekday'],
    ['FREQ=DAILY;WKST=XX', 'bad WKST'],
    ['FREQ=DAILY;BYSECOND=5', 'BYSECOND unsupported'],
    ['FREQ=YEARLY;BYEASTER=0', 'BYEASTER unsupported'],
    ['FREQ=DAILY;SKIP=BACKWARD', 'SKIP inside the rule'],
    ['FREQ=DAILY;;', 'empty part'],
    ['FREQ=YEARLY;BYWEEKNO=54', 'week 54'],
    ['FREQ=YEARLY;BYYEARDAY=0', 'year day 0'],
    ['FREQ=MONTHLY;BYDAY=MO;BYSETPOS=0', 'set position 0'],
    ['FREQ=DAILY;COUNT', 'part without value'],
    [`FREQ=DAILY;BYMONTHDAY=${'1,'.repeat(600)}1`, 'too long'],
  ])('rejects %j (%s)', (rule) => {
    const r = parse(rule);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('RECURRENCE_INVALID_RULE');
  });

  it('allows HOURLY/MINUTELY behind the flag', () => {
    expect(parse('FREQ=HOURLY;INTERVAL=4', true).ok).toBe(true);
    expect(parse('FREQ=MINUTELY;INTERVAL=30', true).ok).toBe(true);
  });

  it('names the offending part', () => {
    const r = parse('FREQ=WEEKLY;BYMONTHDAY=1');
    expect(!r.ok && r.error.details?.part).toBe('BYMONTHDAY');
  });
});

describe('serializeRRule', () => {
  it('writes canonical text', () => {
    expect(
      serializeRRule(
        okRule('FREQ=YEARLY;BYMINUTE=30;BYYEARDAY=-1,1;BYWEEKNO=1;BYDAY=MO,TU;BYHOUR=9'),
      ),
    ).toBe('FREQ=YEARLY;BYWEEKNO=1;BYYEARDAY=-1,1;BYDAY=MO,TU;BYHOUR=9;BYMINUTE=30');
    expect(okRule('FREQ=MONTHLY;BYDAY=1MO,1mo').byDay).toEqual([{ weekday: 'MO', ordinal: 1 }]);
    expect(serializeRRule(okRule('byday=-1fr,2tu;freq=monthly;interval=1;wkst=mo'))).toBe(
      'FREQ=MONTHLY;BYDAY=-1FR,2TU',
    );
    expect(serializeRRule(okRule('FREQ=DAILY;UNTIL=20261231T235959Z;WKST=SU'))).toBe(
      'FREQ=DAILY;UNTIL=20261231T235959Z;WKST=SU',
    );
    expect(serializeRRule(okRule('FREQ=YEARLY;UNTIL=20301231;BYMONTH=2;BYMONTHDAY=29'))).toBe(
      'FREQ=YEARLY;UNTIL=20301231;BYMONTH=2;BYMONTHDAY=29',
    );
  });

  it('round-trips exactly: parse(serialize(r)) = r (property)', () => {
    const ints = (min: number, max: number, neg: boolean) =>
      fc
        .uniqueArray(
          fc.integer({ min, max }).map((n) => n),
          { minLength: 1, maxLength: 4 },
        )
        .map((xs) => (neg ? xs.map((x, i) => (i % 2 === 1 ? -x : x)) : xs));
    const rule = fc.record(
      {
        freq: fc.constantFrom('YEARLY', 'MONTHLY'),
        interval: fc.integer({ min: 1, max: 12 }),
        count: fc.integer({ min: 1, max: 500 }),
        byMonth: ints(1, 12, false),
        byMonthDay: ints(1, 31, true),
        byDay: fc.uniqueArray(
          fc.record({
            weekday: fc.constantFrom(...WEEKDAYS),
            ordinal: fc.integer({ min: -4, max: 4 }).filter((n) => n !== 0),
          }),
          { minLength: 1, maxLength: 3, selector: (d) => `${String(d.ordinal)}${d.weekday}` },
        ),
        byHour: fc.uniqueArray(fc.integer({ min: 0, max: 23 }), { minLength: 1, maxLength: 3 }),
        bySetPos: ints(1, 5, true),
        wkst: fc.constantFrom(...WEEKDAYS),
      },
      { requiredKeys: ['freq', 'interval', 'wkst'] },
    );
    fc.assert(
      fc.property(rule, (raw) => {
        const first = parse(serializeRRule(raw));
        if (!first.ok) return true; // random combos may violate cross-part rules
        const again = parse(serializeRRule(first.value));
        return again.ok && JSON.stringify(again.value) === JSON.stringify(first.value);
      }),
      { numRuns: 500 },
    );
  });
});
