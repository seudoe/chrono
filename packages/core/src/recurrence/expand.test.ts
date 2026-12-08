import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  I,
  KOLKATA,
  LONDON,
  LORD_HOWE,
  NY,
  itemId,
  makeItem,
  moment,
  period,
} from '../../test/fixtures.js';
import type { Item, RecurrenceException } from '../model/index.js';
import {
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  toZoned,
  type IanaZone,
  type Instant,
  type Window,
} from '../time/index.js';
import { expand, isOccurrenceOf, nextOccurrences, type Occurrence } from './index.js';

const W = (start: string, end: string): Window => ({ start: I(start), end: I(end) });
const local = (s: string, zone: IanaZone): Instant => {
  const r = localToInstant(s, zone);
  if (!r.ok) throw new Error(s);
  return r.value.instant;
};
const series = (rrule: string, at: string, zone: IanaZone, extra: Partial<Item> = {}): Item =>
  makeItem({
    id: itemId(1),
    temporal: { shape: 'moment', at: local(at, zone), zone },
    recurrence: { kind: 'rule', rrule },
    ...extra,
  });
const run = (
  item: Item,
  window: Window,
  ex: RecurrenceException[] = [],
  opts = {},
): Occurrence[] => {
  const r = expand(item, ex, window, opts);
  if (!r.ok) throw new Error(r.error.message);
  return r.value.occurrences;
};
const rids = (occ: Occurrence[]) => occ.map((o) => o.recurrenceId);
const localTimes = (occ: Occurrence[], zone: IanaZone) =>
  occ.map((o) => {
    const t = o.item.temporal;
    const at = t.shape === 'moment' ? t.at : t.shape === 'interval' ? t.start : null;
    return at === null ? '' : toZoned(at, zone).toPlainDateTime().toString().slice(0, 16);
  });
const dates = (occ: Occurrence[]) =>
  occ.map((o) => (o.item.temporal.shape === 'calendar_period' ? o.item.temporal.startDate : ''));
const cancel = (rid: string): RecurrenceException => ({
  seriesId: itemId(1),
  recurrenceId: rid as Instant,
  kind: 'cancelled',
  revision: 0,
});
const override = (rid: string, o: RecurrenceException['override']): RecurrenceException => ({
  seriesId: itemId(1),
  recurrenceId: rid as Instant,
  kind: 'override',
  override: o,
  revision: 0,
});
const WIDE = W('2020-01-01T00:00:00Z', '2040-01-01T00:00:00Z');

describe('§5.3 hard cases (named)', () => {
  it('yearly on Feb 29, skip=omit (default): only leap years', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2028-02-29', '2028-03-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY;COUNT=3' },
    });
    expect(dates(run(s, WIDE))).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
  });

  it('yearly on Feb 29, skip=backward: Feb 28 in common years', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2028-02-29', '2028-03-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY;COUNT=4', skip: 'backward' },
    });
    expect(dates(run(s, WIDE))).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28']);
  });

  it('yearly on Feb 29, skip=forward: Mar 1 in common years', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2028-02-29', '2028-03-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY;COUNT=4', skip: 'forward' },
    });
    expect(dates(run(s, WIDE))).toEqual(['2028-02-29', '2029-03-01', '2030-03-01', '2031-03-01']);
  });

  it('monthly on the 31st: omit skips short months; backward/forward adjust', () => {
    const base = { id: itemId(1), temporal: period('2026-01-31', '2026-02-01') };
    const omit = makeItem({ ...base, recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;COUNT=4' } });
    expect(dates(run(omit, WIDE))).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31',
      '2026-07-31',
    ]);
    const back = makeItem({
      ...base,
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;COUNT=4', skip: 'backward' },
    });
    expect(dates(run(back, WIDE))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    const fwd = makeItem({
      ...base,
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;COUNT=4', skip: 'forward' },
    });
    expect(dates(run(fwd, WIDE))).toEqual(['2026-01-31', '2026-03-01', '2026-03-31', '2026-05-01']);
  });

  it('BYMONTHDAY=-1 means the last day of every month', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-01-31', '2026-02-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3' },
    });
    expect(dates(run(s, WIDE))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  it('SKIP=forward never duplicates a day the rule also generates', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-01-01', '2026-01-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;BYMONTHDAY=1,31;COUNT=6', skip: 'forward' },
    });
    expect(dates(run(s, WIDE))).toEqual([
      '2026-01-01',
      '2026-01-31',
      '2026-02-01',
      '2026-03-01',
      '2026-03-31',
      '2026-04-01',
    ]);
  });

  it('SKIP-adjusted days still obey BYDAY limits', () => {
    // 31st or (skip backward) last day, but only when it is a Friday
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-07-31', '2026-08-01'),
      recurrence: {
        kind: 'rule',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=31;BYDAY=FR;COUNT=3',
        skip: 'backward',
      },
    });
    expect(dates(run(s, WIDE))).toEqual(['2026-07-31', '2027-04-30', '2027-12-31']);
  });

  it('local time in a DST gap: shifted forward and flagged dst-gap', () => {
    const s = series('FREQ=DAILY;COUNT=3', '2026-03-07T02:30', NY);
    const occ = run(s, WIDE);
    expect(localTimes(occ, NY)).toEqual([
      '2026-03-07T02:30',
      '2026-03-08T03:30',
      '2026-03-09T02:30',
    ]);
    expect(occ.map((o) => o.adjusted)).toEqual([undefined, 'dst-gap', undefined]);
  });

  it('ambiguous local time: the earlier instant', () => {
    const s = series('FREQ=DAILY;COUNT=3', '2026-10-31T01:30', NY);
    expect(rids(run(s, WIDE))).toEqual([
      '2026-10-31T05:30:00Z',
      '2026-11-01T05:30:00Z',
      '2026-11-02T06:30:00Z',
    ]);
  });

  it('Lord Howe 30-minute DST gap', () => {
    const s = series('FREQ=DAILY;COUNT=3', '2026-10-03T02:15', LORD_HOWE);
    const occ = run(s, WIDE);
    expect(localTimes(occ, LORD_HOWE)).toEqual([
      '2026-10-03T02:15',
      '2026-10-04T02:45',
      '2026-10-05T02:15',
    ]);
    expect(occ[1]?.adjusted).toBe('dst-gap');
  });

  it('COUNT counts cancelled occurrences (RFC semantics)', () => {
    const s = series('FREQ=DAILY;COUNT=5', '2026-06-01T09:00', NY);
    const all = rids(run(s, WIDE));
    const occ = run(s, WIDE, [cancel(all[1]!), cancel(all[3]!)]);
    expect(rids(occ)).toEqual([all[0], all[2], all[4]]);
  });

  it('an override moved INTO the window is included even if its original start is outside', () => {
    const s = series('FREQ=WEEKLY;UNTIL=20261231T000000Z', '2026-06-01T09:00', LONDON);
    const firstRid = rids(run(s, WIDE))[0]!;
    const window = W('2026-06-20T00:00:00Z', '2026-06-21T00:00:00Z');
    expect(run(s, window)).toEqual([]);
    const moved = override(firstRid, {
      temporal: moment('2026-06-20T12:00:00Z', LONDON),
      title: 'Moved',
    });
    const occ = run(s, window, [moved]);
    expect(rids(occ)).toEqual([firstRid]);
    expect(occ[0]?.item.title).toBe('Moved');
    expect(occ[0]?.isException).toBe(true);
  });

  it('an override moved OUT of the window is dropped', () => {
    const s = series('FREQ=WEEKLY;UNTIL=20261231T000000Z', '2026-06-01T09:00', LONDON);
    const window = W('2026-06-01T00:00:00Z', '2026-06-02T00:00:00Z');
    const [first] = rids(run(s, window));
    expect(
      run(s, window, [override(first!, { temporal: moment('2026-07-15T12:00:00Z', LONDON) })]),
    ).toEqual([]);
  });

  it('orphaned overrides (no such occurrence) are ignored by expansion', () => {
    const s = series('FREQ=WEEKLY;UNTIL=20261231T000000Z', '2026-06-01T09:00', LONDON);
    const bogus = override('2026-06-02T08:00:00Z', {
      temporal: moment('2026-06-03T12:00:00Z', LONDON),
    });
    expect(run(s, W('2026-06-03T00:00:00Z', '2026-06-04T00:00:00Z'), [bogus])).toEqual([]);
    expect(isOccurrenceOf(s, I('2026-06-02T08:00:00Z'))).toBe(false);
    expect(isOccurrenceOf(s, I('2026-06-01T08:00:00Z'))).toBe(true);
    expect(isOccurrenceOf(s, '2026-06-01' as never)).toBe(false);
  });

  it('infinite rule, huge window: capped and truncated', () => {
    const s = series('FREQ=DAILY', '2026-01-01T09:00', NY);
    const r = expand(s, [], W('2026-01-01T00:00:00Z', '2400-01-01T00:00:00Z'), {
      maxIterations: 1000,
    });
    expect(r.ok && r.value.truncated).toBe(true);
    expect(r.ok && r.value.occurrences.length).toBeLessThan(1000);
  });

  it('a rule that never matches terminates via the cap', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-02-01', '2026-02-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30' },
    });
    const r = expand(s, [], WIDE, { maxIterations: 5000 });
    expect(r.ok && r.value.truncated).toBe(true);
    expect(r.ok && dates(r.value.occurrences)).toEqual(['2026-02-01']); // DTSTART is always the first
  });

  it('user travels: rule series stay pinned to their zone; calendar periods stay on their dates', () => {
    const s = series('FREQ=DAILY;COUNT=2', '2026-06-01T09:00', KOLKATA);
    const atKolkata = rids(run(s, WIDE));
    expect(rids(run(s, WIDE, [], { viewerZone: NY }))).toEqual(atKolkata);
    const p = makeItem({
      id: itemId(1),
      temporal: period('2026-06-01', '2026-06-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=2' },
    });
    expect(dates(run(p, WIDE, [], { viewerZone: NY }))).toEqual(
      dates(run(p, WIDE, [], { viewerZone: KOLKATA })),
    );
  });
});

describe('expansion details', () => {
  it('non-recurring items expand to themselves when they overlap', () => {
    const item = makeItem();
    expect(run(item, W('2026-12-05T00:00:00Z', '2026-12-06T00:00:00Z'))).toHaveLength(1);
    expect(run(item, W('2026-12-06T00:00:00Z', '2026-12-07T00:00:00Z'))).toHaveLength(0);
  });

  it('intervals keep their exact duration and overlap the window by their span', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: {
        shape: 'interval',
        start: I('2026-06-01T22:00:00Z'),
        startZone: LONDON,
        end: I('2026-06-02T02:00:00Z'),
        endZone: LONDON,
      },
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=3' },
    });
    const occ = run(s, W('2026-06-03T01:00:00Z', '2026-06-03T02:00:00Z'));
    expect(rids(occ)).toEqual(['2026-06-02T22:00:00Z']);
    const t = occ[0]!.item.temporal;
    expect(t.shape === 'interval' && t.end).toBe('2026-06-03T02:00:00Z');
    expect(occ[0]!.item.recurrence).toBeUndefined();
  });

  it('UNTIL is inclusive; date UNTIL on a timed series means the end of that day', () => {
    const s = series('FREQ=DAILY;UNTIL=20260603T080000Z', '2026-06-01T09:00', LONDON);
    expect(rids(run(s, WIDE))).toHaveLength(3);
    const d = series('FREQ=DAILY;UNTIL=20260603', '2026-06-01T23:30', KOLKATA);
    expect(localTimes(run(d, WIDE), KOLKATA)).toEqual([
      '2026-06-01T23:30',
      '2026-06-02T23:30',
      '2026-06-03T23:30',
    ]);
  });

  it('date series accept an instant UNTIL (its UTC date)', () => {
    const p = makeItem({
      id: itemId(1),
      temporal: period('2026-06-01', '2026-06-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;UNTIL=20260603T120000Z' },
    });
    expect(dates(run(p, WIDE))).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
  });

  it('RDATEs add occurrences (sorted, de-duplicated, not counted by COUNT)', () => {
    const s = series('FREQ=WEEKLY;COUNT=2', '2026-06-01T09:00', LONDON, {});
    const withR = makeItem({
      ...s,
      recurrence: {
        kind: 'rule',
        rrule: 'FREQ=WEEKLY;COUNT=2',
        rdates: [I('2026-06-03T12:00:00Z'), I('2026-06-01T08:00:00Z'), I('2026-06-03T12:00:00Z')],
      },
    });
    expect(rids(run(withR, WIDE))).toEqual([
      '2026-06-01T08:00:00Z',
      '2026-06-03T12:00:00Z',
      '2026-06-08T08:00:00Z',
    ]);
    const dateSeries = makeItem({
      id: itemId(1),
      temporal: period('2026-06-01', '2026-06-02'),
      recurrence: {
        kind: 'rule',
        rrule: 'FREQ=WEEKLY;COUNT=1',
        rdates: ['2026-06-05' as never, I('2026-06-10T23:00:00Z')],
      },
    });
    expect(dates(run(dateSeries, WIDE))).toEqual(['2026-06-01', '2026-06-05', '2026-06-10']);
    const timedWithDate = makeItem({
      ...s,
      recurrence: { kind: 'rule', rrule: 'FREQ=WEEKLY;COUNT=1', rdates: ['2026-06-05' as never] },
    });
    expect(rids(run(timedWithDate, WIDE))).toEqual(['2026-06-01T08:00:00Z']);
  });

  it('RDATEs all before the window are skipped by seek', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: moment('2026-01-01T09:00:00Z', LONDON),
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY', rdates: [I('2026-01-15T09:00:00Z')] },
    });
    expect(rids(run(s, W('2027-03-01T00:00:00Z', '2027-03-02T00:00:00Z')))).toEqual([
      '2027-03-01T09:00:00Z',
    ]);
  });

  it('RDATEs work with a window far into an infinite series', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: moment('2026-01-01T09:00:00Z', LONDON),
      recurrence: {
        kind: 'rule',
        rrule: 'FREQ=MONTHLY',
        rdates: [I('2026-01-15T09:00:00Z'), I('2030-06-15T09:00:00Z')],
      },
    });
    expect(rids(run(s, W('2030-06-01T00:00:00Z', '2030-07-01T00:00:00Z')))).toEqual([
      '2030-06-01T08:00:00Z',
      '2030-06-15T09:00:00Z',
    ]);
  });

  it('rejects invalid rules and shapes', () => {
    const bad = (item: Item) => {
      const r = expand(item, [], WIDE);
      return !r.ok && r.error.code;
    };
    expect(bad(series('FREQ=NOPE', '2026-06-01T09:00', LONDON))).toBe('RECURRENCE_INVALID_RULE');
    expect(
      bad(
        makeItem({
          temporal: period('2026-06-01', '2026-06-02'),
          recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;BYHOUR=9' },
        }),
      ),
    ).toBe('RECURRENCE_INVALID_RULE');
    expect(
      bad(
        makeItem({
          temporal: period('2026-06-01', '2026-06-02'),
          recurrence: { kind: 'interval', every: 'PT34H' as never },
        }),
      ),
    ).toBe('RECURRENCE_INVALID_RULE');
    expect(bad(makeItem({ recurrence: { kind: 'interval', every: 'PT10M' as never } }))).toBe(
      'RECURRENCE_INVALID_RULE',
    );
    expect(
      nextOccurrences(
        series('FREQ=NOPE', '2026-06-01T09:00', LONDON),
        [],
        I('2026-01-01T00:00:00Z'),
        1,
      ).ok,
    ).toBe(false);
  });

  it('exceptions of other series are ignored', () => {
    const s = series('FREQ=DAILY;COUNT=2', '2026-06-01T09:00', LONDON);
    const [first] = rids(run(s, WIDE));
    expect(run(s, WIDE, [{ ...cancel(first!), seriesId: itemId(99) }])).toHaveLength(2);
  });

  it('sub-daily rules behind the flag', () => {
    const s = series('FREQ=HOURLY;INTERVAL=6;COUNT=4', '2026-06-01T09:15', LONDON);
    expect(expand(s, [], WIDE).ok).toBe(false);
    expect(localTimes(run(s, WIDE, [], { allowSubDaily: true }), LONDON)).toEqual([
      '2026-06-01T09:15',
      '2026-06-01T15:15',
      '2026-06-01T21:15',
      '2026-06-02T03:15',
    ]);
    const m = series('FREQ=MINUTELY;INTERVAL=20;BYHOUR=9;COUNT=4', '2026-06-01T09:00', LONDON);
    expect(localTimes(run(m, WIDE, [], { allowSubDaily: true }), LONDON)).toEqual([
      '2026-06-01T09:00',
      '2026-06-01T09:20',
      '2026-06-01T09:40',
      '2026-06-02T09:00',
    ]);
    const h = series('FREQ=HOURLY;BYHOUR=9,10;BYMINUTE=0,30', '2026-06-01T09:00', LONDON);
    expect(
      localTimes(
        run(h, W('2026-06-01T00:00:00Z', '2026-06-01T12:00:00Z'), [], { allowSubDaily: true }),
        LONDON,
      ),
    ).toEqual(['2026-06-01T09:00', '2026-06-01T09:30', '2026-06-01T10:00', '2026-06-01T10:30']);
    const far = series('FREQ=MINUTELY;INTERVAL=90', '2026-06-01T00:00', LONDON);
    expect(
      localTimes(
        run(far, W('2026-07-01T00:00:00Z', '2026-07-01T03:00:00Z'), [], { allowSubDaily: true }),
        LONDON,
      ),
    ).toEqual(['2026-07-01T01:30', '2026-07-01T03:00']);
    const farH = series('FREQ=HOURLY;INTERVAL=5', '2026-06-01T00:00', LONDON);
    expect(
      rids(
        run(farH, W('2026-07-01T00:00:00Z', '2026-07-01T06:00:00Z'), [], { allowSubDaily: true }),
      ),
    ).toHaveLength(1);
  });

  it('UNTIL ends a series even when periods stop matching', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-01-31', '2026-02-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY;BYMONTHDAY=31;UNTIL=20260415' },
    });
    expect(dates(run(s, WIDE))).toEqual(['2026-01-31', '2026-03-31']);
    const y = makeItem({
      id: itemId(1),
      temporal: period('2026-02-01', '2026-02-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30;UNTIL=20300101' },
    });
    expect(dates(run(y, WIDE))).toEqual(['2026-02-01']);
    const w = makeItem({
      id: itemId(1),
      temporal: period('2026-02-02', '2026-02-03'),
      recurrence: {
        kind: 'rule',
        rrule: 'FREQ=WEEKLY;BYMONTH=13;UNTIL=20260301'.replace('BYMONTH=13;', ''),
      },
    });
    expect(dates(run(w, WIDE))).toHaveLength(4);
    const h = series('FREQ=HOURLY;BYHOUR=3;UNTIL=20260602T000000Z', '2026-06-01T09:00', LONDON);
    expect(rids(run(h, WIDE, [], { allowSubDaily: true }))).toHaveLength(1);
  });
});

describe('interval recurrence ("every 34 hours")', () => {
  const every34 = (extra: Partial<NonNullable<Item['recurrence']>> = {}) =>
    makeItem({
      id: itemId(1),
      temporal: moment('2026-03-07T12:00:00Z', NY),
      recurrence: { kind: 'interval', every: 'PT34H' as never, ...extra } as Item['recurrence'],
    });

  it('gaps are exactly `every` across DST (no wall-clock adjustment)', () => {
    const occ = run(every34({ count: 5 }), WIDE);
    const ms = occ.map((o) => instantToEpochMs(o.recurrenceId as Instant));
    for (let i = 1; i < ms.length; i++) expect(ms[i]! - ms[i - 1]!).toBe(34 * 3_600_000);
    expect(occ.some((o) => o.adjusted !== undefined)).toBe(false);
  });

  it('count, until and windows far from the anchor', () => {
    expect(run(every34({ count: 3 }), WIDE)).toHaveLength(3);
    expect(run(every34({ until: I('2026-03-10T00:00:00Z') }), WIDE)).toHaveLength(2);
    const far = run(every34(), W('2027-03-01T00:00:00Z', '2027-03-03T00:00:00Z'));
    expect(far.length).toBeGreaterThan(0);
    for (const o of far) {
      const d =
        instantToEpochMs(o.recurrenceId as Instant) - instantToEpochMs(I('2026-03-07T12:00:00Z'));
      expect(d % (34 * 3_600_000)).toBe(0);
    }
    const capped = expand(every34(), [], WIDE, { maxIterations: 10 });
    expect(capped.ok && capped.value.truncated).toBe(true);
    const counted = run(every34({ count: 400 }), W('2026-12-01T00:00:00Z', '2026-12-05T00:00:00Z'));
    expect(counted.length).toBeGreaterThan(0);
  });
});

describe('nextOccurrences', () => {
  const s = series('FREQ=WEEKLY;BYDAY=MO,TH', '2026-06-01T09:00', LONDON);

  it('returns the next n strictly after the instant', () => {
    const next = nextOccurrences(s, [], I('2026-06-01T08:00:00Z'), 3);
    expect(next.ok && rids(next.value)).toEqual([
      '2026-06-04T08:00:00Z',
      '2026-06-08T08:00:00Z',
      '2026-06-11T08:00:00Z',
    ]);
    expect(nextOccurrences(s, [], I('2026-06-01T08:00:00Z'), 0)).toEqual({ ok: true, value: [] });
  });

  it('skips cancellations and orders overrides by their new time', () => {
    const ex = [
      cancel('2026-06-04T08:00:00Z'),
      override('2026-06-08T08:00:00Z', { temporal: moment('2026-06-20T08:00:00Z', LONDON) }),
    ];
    const next = nextOccurrences(s, ex, I('2026-06-01T08:00:00Z'), 3);
    expect(
      next.ok && next.value.map((o) => o.item.temporal.shape === 'moment' && o.item.temporal.at),
    ).toEqual(['2026-06-11T08:00:00Z', '2026-06-15T08:00:00Z', '2026-06-18T08:00:00Z']);
  });

  it('includes an earlier occurrence overridden to after `after`', () => {
    const ex = [
      override('2026-06-01T08:00:00Z', { temporal: moment('2026-06-02T08:00:00Z', LONDON) }),
    ];
    const next = nextOccurrences(s, ex, I('2026-06-01T12:00:00Z'), 1);
    expect(next.ok && rids(next.value)).toEqual(['2026-06-01T08:00:00Z']);
    const bogus = [
      override('2026-06-02T08:00:00Z', { temporal: moment('2026-06-02T09:00:00Z', LONDON) }),
    ];
    const n2 = nextOccurrences(s, bogus, I('2026-06-01T12:00:00Z'), 1);
    expect(n2.ok && rids(n2.value)).toEqual(['2026-06-04T08:00:00Z']);
    const past = [
      override('2026-06-04T08:00:00Z', { temporal: moment('2026-05-01T09:00:00Z', LONDON) }),
    ];
    const n3 = nextOccurrences(s, past, I('2026-06-01T12:00:00Z'), 1);
    expect(n3.ok && rids(n3.value)).toEqual(['2026-06-08T08:00:00Z']);
  });

  it('works for finite, date and non-recurring series', () => {
    const finite = series('FREQ=DAILY;COUNT=2', '2026-06-01T09:00', LONDON);
    const n = nextOccurrences(finite, [], I('2026-06-01T08:00:00Z'), 5);
    expect(n.ok && rids(n.value)).toEqual(['2026-06-02T08:00:00Z']);
    const p = makeItem({
      id: itemId(1),
      temporal: period('2026-06-01', '2026-06-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=YEARLY' },
    });
    const np = nextOccurrences(p, [], I('2026-06-01T00:00:00Z'), 2);
    expect(np.ok && dates(np.value)).toEqual(['2027-06-01', '2028-06-01']);
    const single = nextOccurrences(makeItem(), [], I('2026-01-01T00:00:00Z'), 2);
    expect(single.ok && single.value).toHaveLength(1);
  });
});

describe('properties (fast-check)', () => {
  const rules = fc.constantFrom(
    'FREQ=DAILY',
    'FREQ=DAILY;INTERVAL=3',
    'FREQ=WEEKLY;BYDAY=MO,WE,FR',
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU',
    'FREQ=MONTHLY;BYDAY=2TU',
    'FREQ=MONTHLY;BYMONTHDAY=31',
    'FREQ=MONTHLY;BYMONTHDAY=-1',
    'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
    'FREQ=YEARLY;BYMONTH=3,10;BYDAY=-1SU',
    'FREQ=DAILY;BYHOUR=1,2,3;BYMINUTE=0,30',
  );
  const zones = fc.constantFrom(NY, LONDON, KOLKATA, LORD_HOWE, 'Pacific/Apia' as IanaZone);
  const day = 86_400_000;
  const base = instantToEpochMs(I('2025-01-01T00:00:00Z'));
  const arb = fc.record({
    rule: rules,
    zone: zones,
    startDay: fc.integer({ min: 0, max: 700 }),
    minute: fc.integer({ min: 0, max: 24 * 4 - 1 }).map((q) => q * 15),
    a: fc.integer({ min: 0, max: 900 }),
    b: fc.integer({ min: 1, max: 60 }),
    c: fc.integer({ min: 1, max: 60 }),
  });
  const mk = (x: { rule: string; zone: IanaZone; startDay: number; minute: number }) =>
    makeItem({
      id: itemId(1),
      temporal: {
        shape: 'moment',
        at: instantFromEpochMs(base + x.startDay * day + x.minute * 60_000),
        zone: x.zone,
      },
      recurrence: { kind: 'rule', rrule: x.rule },
    });
  const win = (fromDay: number, toDay: number): Window => ({
    start: instantFromEpochMs(base + fromDay * day),
    end: instantFromEpochMs(base + toDay * day),
  });

  it('expansion is sorted, duplicate-free and window-bounded', () => {
    fc.assert(
      fc.property(arb, (x) => {
        const w = win(x.a, x.a + x.b + x.c);
        const ms = run(mk(x), w).map((o) => instantToEpochMs(o.recurrenceId as Instant));
        const lo = instantToEpochMs(w.start);
        const hi = instantToEpochMs(w.end);
        return ms.every((m, i) => m >= lo && m < hi && (i === 0 || m > ms[i - 1]!));
      }),
      { numRuns: 300 },
    );
  });

  it('expand[a,c) = expand[a,b) ∪ expand[b,c)', () => {
    fc.assert(
      fc.property(arb, (x) => {
        const item = mk(x);
        const whole = rids(run(item, win(x.a, x.a + x.b + x.c)));
        const parts = [
          ...rids(run(item, win(x.a, x.a + x.b))),
          ...rids(run(item, win(x.a + x.b, x.a + x.b + x.c))),
        ];
        return JSON.stringify(whole) === JSON.stringify(parts);
      }),
      { numRuns: 300 },
    );
  });

  it('wall-clock stability: every unflagged occurrence keeps a rule time of day in the series zone', () => {
    fc.assert(
      fc.property(
        arb.filter((x) => !x.rule.includes('BYHOUR')),
        (x) => {
          const item = mk(x);
          const t = item.temporal;
          if (t.shape !== 'moment') return false;
          const z0 = toZoned(t.at, x.zone);
          const startHm = z0.hour * 60 + z0.minute;
          return run(item, win(x.a, x.a + 90)).every((o) => {
            if (o.adjusted !== undefined) return true;
            const z = toZoned(o.recurrenceId as Instant, x.zone);
            return z.hour * 60 + z.minute === startHm;
          });
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('engine edge cases', () => {
  const dateSeries = (start: string, end: string, rrule: string, skip?: 'backward' | 'forward') =>
    makeItem({
      id: itemId(1),
      temporal: period(start, end),
      recurrence: { kind: 'rule', rrule, ...(skip === undefined ? {} : { skip }) },
    });

  it('SKIP only adjusts months allowed by BYMONTH', () => {
    const s = dateSeries(
      '2026-02-28',
      '2026-03-01',
      'FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=30;COUNT=3',
      'backward',
    );
    expect(dates(run(s, WIDE))).toEqual(['2026-02-28', '2027-02-28', '2028-02-29']);
  });

  it('BYSETPOS beyond the period size selects nothing for that period', () => {
    const s = dateSeries('2026-06-29', '2026-06-30', 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=5;COUNT=3');
    expect(dates(run(s, WIDE))).toEqual(['2026-06-29', '2026-08-31', '2026-11-30']);
  });

  it('UNTIL ends DAILY and WEEKLY rules whose periods stop matching (no truncation)', () => {
    const daily = expand(
      dateSeries('2026-01-30', '2026-01-31', 'FREQ=DAILY;BYMONTH=1;UNTIL=20260301'),
      [],
      WIDE,
    );
    expect(daily.ok && dates(daily.value.occurrences)).toEqual(['2026-01-30', '2026-01-31']);
    expect(daily.ok && daily.value.truncated).toBe(false);
    const weekly = expand(
      dateSeries('2026-01-26', '2026-01-27', 'FREQ=WEEKLY;BYMONTH=1;UNTIL=20260401'),
      [],
      WIDE,
    );
    expect(weekly.ok && dates(weekly.value.occurrences)).toEqual(['2026-01-26']);
    expect(weekly.ok && weekly.value.truncated).toBe(false);
  });

  it('sub-daily filters: BYDAY on HOURLY, BYMINUTE on MINUTELY, UNTIL on MINUTELY', () => {
    const sub = { allowSubDaily: true };
    const hourly = series('FREQ=HOURLY;INTERVAL=12;BYDAY=MO;COUNT=3', '2026-06-01T09:00', LONDON);
    expect(localTimes(run(hourly, WIDE, [], sub), LONDON)).toEqual([
      '2026-06-01T09:00',
      '2026-06-01T21:00',
      '2026-06-08T09:00',
    ]);
    const minutely = series(
      'FREQ=MINUTELY;INTERVAL=15;BYMINUTE=0;COUNT=3',
      '2026-06-01T09:00',
      LONDON,
    );
    expect(localTimes(run(minutely, WIDE, [], sub), LONDON)).toEqual([
      '2026-06-01T09:00',
      '2026-06-01T10:00',
      '2026-06-01T11:00',
    ]);
    const until = series(
      'FREQ=MINUTELY;INTERVAL=30;BYHOUR=9;UNTIL=20260602T120000Z',
      '2026-06-01T09:00',
      LONDON,
    );
    const r = expand(until, [], WIDE, sub);
    expect(r.ok && localTimes(r.value.occurrences, LONDON)).toEqual([
      '2026-06-01T09:00',
      '2026-06-01T09:30',
      '2026-06-02T09:00',
      '2026-06-02T09:30',
    ]);
    expect(r.ok && r.value.truncated).toBe(false);
  });
});

describe('exceptions: remaining paths', () => {
  it('an override moved from outside the window to elsewhere outside it is not included', () => {
    const s = series('FREQ=WEEKLY;UNTIL=20261231T000000Z', '2026-06-01T09:00', LONDON);
    const [first] = rids(run(s, WIDE));
    const ex = [override(first!, { temporal: moment('2026-09-01T12:00:00Z', LONDON) })];
    expect(run(s, W('2026-06-20T00:00:00Z', '2026-06-21T00:00:00Z'), ex)).toEqual([]);
  });

  it('date-series overrides move into a window by date', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-06-01', '2026-06-02'),
      recurrence: { kind: 'rule', rrule: 'FREQ=WEEKLY' },
    });
    const ex = [override('2026-06-01', { temporal: period('2026-07-10', '2026-07-11') })];
    const occ = run(s, W('2026-07-10T00:00:00Z', '2026-07-11T00:00:00Z'), ex);
    expect(rids(occ)).toEqual(['2026-06-01']);
    expect(dates(occ)).toEqual(['2026-07-10']);
    const next = nextOccurrences(s, ex, I('2026-06-25T00:00:00Z'), 3);
    expect(next.ok && dates(next.value)).toEqual(['2026-06-29', '2026-07-06', '2026-07-10']);
    expect(isOccurrenceOf(s, '2026-06-08' as never)).toBe(true);
    expect(isOccurrenceOf(s, '2026-06-09' as never)).toBe(false);
    expect(isOccurrenceOf(s, I('2026-06-08T00:00:00Z'))).toBe(false);
  });

  it('an override moved in from before the window onto another occurrence sorts by recurrenceId', () => {
    const s = series('FREQ=WEEKLY', '2026-06-01T09:00', LONDON);
    const ex = [
      override('2026-06-01T08:00:00Z', { temporal: moment('2026-09-07T08:00:00Z', LONDON) }),
    ];
    const occ = run(s, W('2026-09-07T00:00:00Z', '2026-09-08T00:00:00Z'), ex);
    expect(rids(occ)).toEqual(['2026-06-01T08:00:00Z', '2026-09-07T08:00:00Z']);
  });

  it('occurrences at the same start are ordered by recurrenceId', () => {
    const s = series('FREQ=DAILY;COUNT=3', '2026-06-01T09:00', LONDON);
    const all = rids(run(s, WIDE));
    const ex = [override(all[2]!, { temporal: moment(all[1]!, LONDON) })];
    expect(rids(run(s, WIDE, ex))).toEqual([all[0], all[1], all[2]]);
    const ex2 = [override(all[0]!, { temporal: moment(all[1]!, LONDON) })];
    expect(rids(run(s, WIDE, ex2))).toEqual([all[0], all[1], all[2]]);
  });

  it('nextOccurrences flags DST gaps unless overridden, and ignores overrides staying in the past', () => {
    const s = series('FREQ=DAILY;COUNT=3', '2026-03-07T02:30', NY);
    const gap = nextOccurrences(s, [], I('2026-03-07T12:00:00Z'), 1);
    expect(gap.ok && gap.value[0]?.adjusted).toBe('dst-gap');
    const gapRid = gap.ok ? gap.value[0]!.recurrenceId : '';
    const fixed = nextOccurrences(
      s,
      [override(gapRid, { temporal: moment('2026-03-08T14:00:00Z', NY) })],
      I('2026-03-07T12:00:00Z'),
      1,
    );
    expect(fixed.ok && fixed.value[0]?.adjusted).toBeUndefined();
    const weekly = series('FREQ=WEEKLY', '2026-06-01T09:00', LONDON);
    const past = [
      override('2026-06-01T08:00:00Z', { temporal: moment('2026-06-02T08:00:00Z', LONDON) }),
    ];
    const n = nextOccurrences(weekly, past, I('2026-07-01T00:00:00Z'), 1);
    expect(n.ok && rids(n.value)).toEqual(['2026-07-06T08:00:00Z']);
  });

  it('isOccurrenceOf is false for an invalid rule', () => {
    expect(
      isOccurrenceOf(series('FREQ=NOPE', '2026-06-01T09:00', LONDON), I('2026-06-01T08:00:00Z')),
    ).toBe(false);
  });
});

describe('fast paths and caps', () => {
  it('DAILY limited by BYMONTHDAY', () => {
    const s = series('FREQ=DAILY;BYMONTHDAY=1,-1;COUNT=4', '2026-06-01T09:00', LONDON);
    expect(localTimes(run(s, WIDE), LONDON)).toEqual([
      '2026-06-01T09:00',
      '2026-06-30T09:00',
      '2026-07-01T09:00',
      '2026-07-31T09:00',
    ]);
  });

  it('SKIP=forward seeks one period back so a pushed day is not lost', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: period('2026-01-31', '2026-02-01'),
      recurrence: { kind: 'rule', rrule: 'FREQ=MONTHLY', skip: 'forward' },
    });
    // Feb 31 → Mar 1: generated by the February period, found from a March window.
    expect(dates(run(s, W('2027-03-01T00:00:00Z', '2027-03-02T00:00:00Z')))).toEqual([
      '2027-03-01',
    ]);
  });

  it('the iteration cap truncates plain WEEKLY and DAILY rules too', () => {
    const weekly = expand(series('FREQ=WEEKLY;BYDAY=MO,TH', '2026-06-01T09:00', LONDON), [], WIDE, {
      maxIterations: 100,
    });
    expect(weekly.ok && weekly.value.truncated).toBe(true);
    const daily = expand(series('FREQ=DAILY', '2026-06-01T09:00', LONDON), [], WIDE, {
      maxIterations: 100,
    });
    expect(daily.ok && daily.value.truncated).toBe(true); // The period step fits the budget, the 7-day scan of a limited WEEKLY rule does not.
    const scan = expand(series('FREQ=WEEKLY;BYMONTH=6', '2026-06-01T09:00', LONDON), [], WIDE, {
      maxIterations: 5,
    });
    expect(scan.ok && scan.value.truncated).toBe(true);
  });

  it('interval overrides moved out of order are sorted by their new start', () => {
    const s = makeItem({
      id: itemId(1),
      temporal: {
        shape: 'interval',
        start: I('2026-06-01T08:00:00Z'),
        startZone: LONDON,
        end: I('2026-06-01T09:00:00Z'),
        endZone: LONDON,
      },
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=3' },
    });
    const moved = override('2026-06-03T08:00:00Z', {
      temporal: {
        shape: 'interval',
        start: I('2026-06-01T06:00:00Z'),
        startZone: LONDON,
        end: I('2026-06-01T07:00:00Z'),
        endZone: LONDON,
      },
    });
    expect(rids(run(s, WIDE, [moved]))).toEqual([
      '2026-06-03T08:00:00Z',
      '2026-06-01T08:00:00Z',
      '2026-06-02T08:00:00Z',
    ]);
  });

  it('the parsed-rule cache stays bounded and keeps answering correctly', () => {
    for (let n = 1; n <= 1100; n++) {
      const r = expand(
        series(`FREQ=DAILY;COUNT=${String(n)}`, '2026-06-01T09:00', LONDON),
        [],
        WIDE,
      );
      expect(r.ok && r.value.occurrences.length).toBe(n);
    }
  });
});
