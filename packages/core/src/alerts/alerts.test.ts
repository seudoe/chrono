import { describe, expect, it } from 'vitest';
import { I, NY, UTCZ, itemId, makeItem, moment, period, interval } from '../../test/fixtures.js';
import { createSequentialIdGenerator, newAlertId } from '../ids/index.js';
import type { Alert, Item, RecurrenceException } from '../model/index.js';
import { createFixedClock, type Duration } from '../time/index.js';
import { computeFireTimes, defaultAlertPolicy, type FireTime } from './index.js';

const gen = createSequentialIdGenerator();

const clock = createFixedClock(I('2026-12-01T00:00:00Z'), UTCZ);
const W = { start: I('2026-12-01T00:00:00Z'), end: I('2026-12-31T00:00:00Z') };
const run = (
  items: Item[],
  alerts: Alert[] = [],
  ex: RecurrenceException[] = [],
  w = W,
  c = clock,
): FireTime[] => {
  const r = computeFireTimes({
    items,
    exceptions: ex,
    alerts,
    policy: defaultAlertPolicy,
    window: w,
    clock: c,
  });
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};
const at = (f: FireTime[]): string[] => f.map((x) => x.fireAt);
const userAlert = (item: Item, offset: string, persistent = false): Alert => ({
  id: newAlertId(gen),
  itemId: item.id,
  trigger: { type: 'relative', anchor: 'start', offset: offset as Duration },
  source: 'user',
  channels: ['desktop'],
  persistent,
  enabled: true,
});

describe('alert policy', () => {
  it('priority 0/1 produce nothing', () => {
    expect(run([makeItem({ priority: 1 })])).toEqual([]);
    expect(run([makeItem({ priority: 0 })])).toEqual([]);
  });
  it('normal timed: -15m', () => {
    expect(at(run([makeItem()]))).toEqual(['2026-12-05T08:45:00Z']);
  });
  it('high timed: -1h and -15m', () => {
    expect(at(run([makeItem({ priority: 3 })]))).toEqual([
      '2026-12-05T08:00:00Z',
      '2026-12-05T08:45:00Z',
    ]);
  });
  it('critical timed: -1d, -1h, -15m, 0 (persistent)', () => {
    const f = run([makeItem({ priority: 4 })]);
    expect(at(f)).toEqual([
      '2026-12-04T09:00:00Z',
      '2026-12-05T08:00:00Z',
      '2026-12-05T08:45:00Z',
      '2026-12-05T09:00:00Z',
    ]);
    expect(f.map((x) => x.persistent)).toEqual([false, false, false, true]);
  });
  it('all-day normal fires 09:00 on the day; high also the day before', () => {
    const t = period('2026-12-10', '2026-12-11');
    expect(at(run([makeItem({ temporal: t })]))).toEqual(['2026-12-10T09:00:00Z']);
    expect(at(run([makeItem({ temporal: t, priority: 3 })]))).toEqual([
      '2026-12-09T09:00:00Z',
      '2026-12-10T09:00:00Z',
    ]);
    const crit = run([makeItem({ temporal: t, priority: 4 })]);
    expect(crit.map((x) => x.persistent)).toEqual([false, true]);
  });
  it('all-day uses the clock zone', () => {
    const c = createFixedClock(I('2026-12-01T00:00:00Z'), NY);
    const f = run([makeItem({ temporal: period('2026-12-10', '2026-12-11') })], [], [], W, c);
    expect(at(f)).toEqual(['2026-12-10T14:00:00Z']);
  });
  it('deadlines anchor on the end of an interval', () => {
    const it = makeItem({
      semanticType: 'deadline',
      temporal: interval('2026-12-05T09:00:00Z', '2026-12-06T09:00:00Z'),
    });
    expect(at(run([it]))).toEqual(['2026-12-06T08:45:00Z']);
  });
  it('reminder fires at its own time', () => {
    const it = makeItem({
      semanticType: 'reminder',
      temporal: moment('2026-12-05T09:00:00Z'),
      priority: 0,
    });
    const f = run([it]);
    expect(at(f)).toEqual(['2026-12-05T09:00:00Z']);
    expect(f[0]?.origin).toBe('policy:reminder');
  });
});

describe('user alerts', () => {
  it('relative alert follows the item; a disabled one is ignored', () => {
    const it = makeItem({ priority: 0 });
    const a = userAlert(it, '-PT30M');
    expect(at(run([it], [a]))).toEqual(['2026-12-05T08:30:00Z']);
    expect(run([it], [{ ...a, enabled: false }])).toEqual([]);
    const moved = { ...it, temporal: interval('2026-12-06T09:00:00Z', '2026-12-06T10:00:00Z') };
    expect(at(run([moved], [a]))).toEqual(['2026-12-06T08:30:00Z']);
  });
  it('absolute alert never moves and fires once for a series', () => {
    const it = makeItem({ priority: 0, recurrence: { kind: 'rule', rrule: 'FREQ=DAILY' } });
    const a: Alert = {
      ...userAlert(it, 'PT0S'),
      trigger: { type: 'absolute', at: I('2026-12-07T12:00:00Z') },
    };
    expect(at(run([it], [a]))).toEqual(['2026-12-07T12:00:00Z']);
  });
  it('a user alert beats a policy alert inside the merge window', () => {
    const it = makeItem();
    const a = userAlert(it, '-PT16M', true);
    const f = run([it], [a]);
    expect(f).toHaveLength(1);
    expect(f[0]?.source).toBe('user');
    expect(f[0]?.persistent).toBe(true);
    expect(f[0]?.fireAt).toBe('2026-12-05T08:44:00Z');
  });
  it('alerts further apart than the merge window stay separate', () => {
    const it = makeItem();
    expect(run([it], [userAlert(it, '-PT30M')])).toHaveLength(2);
  });
  it('alert from a relative end anchor', () => {
    const it = makeItem({ priority: 0 });
    const a: Alert = {
      ...userAlert(it, '-PT5M'),
      trigger: { type: 'relative', anchor: 'end', offset: '-PT5M' as Duration },
    };
    expect(at(run([it], [a]))).toEqual(['2026-12-05T09:55:00Z']);
  });
  it('relative alert on an all-day item anchors at the policy time', () => {
    const it = makeItem({ priority: 0, temporal: period('2026-12-10', '2026-12-11') });
    expect(at(run([it], [userAlert(it, '-PT1H')]))).toEqual(['2026-12-10T08:00:00Z']);
  });
});

describe('status, window and series', () => {
  it('completed, cancelled, deleted and log items produce nothing', () => {
    expect(run([makeItem({ status: 'completed' })])).toEqual([]);
    expect(run([makeItem({ status: 'cancelled' })])).toEqual([]);
    expect(run([makeItem({ deletedAt: I('2026-12-02T00:00:00Z') })])).toEqual([]);
    expect(run([makeItem({ semanticType: 'log', status: 'completed' })])).toEqual([]);
  });
  it('past fire times are not returned', () => {
    const late = createFixedClock(I('2026-12-05T08:50:00Z'), UTCZ);
    expect(run([makeItem({ priority: 3 })], [], [], W, late)).toEqual([]);
  });
  it('only fire times inside the window count, even when the item starts outside', () => {
    const w = { start: I('2026-12-04T23:00:00Z'), end: I('2026-12-05T08:50:00Z') };
    const f = run([makeItem({ priority: 3 })], [], [], w);
    expect(f).toHaveLength(2);
    const w2 = { start: I('2026-12-04T23:00:00Z'), end: I('2026-12-05T08:30:00Z') };
    expect(run([makeItem({ priority: 3 })], [], [], w2)).toHaveLength(1);
  });
  it('a daily series fires for each occurrence; a cancelled one is skipped', () => {
    const it = makeItem({
      temporal: moment('2026-12-05T09:00:00Z'),
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=3' },
    });
    const ex: RecurrenceException = {
      seriesId: it.id,
      recurrenceId: I('2026-12-06T09:00:00Z'),
      kind: 'cancelled',
      revision: 0,
    };
    const f = run([it], [], [ex]);
    expect(at(f)).toEqual(['2026-12-05T08:45:00Z', '2026-12-07T08:45:00Z']);
    expect(f.every((x) => x.recurrenceId !== undefined)).toBe(true);
  });
  it('an override that moves an occurrence moves its alert', () => {
    const it = makeItem({
      temporal: moment('2026-12-05T09:00:00Z'),
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY;COUNT=2' },
    });
    const ex: RecurrenceException = {
      seriesId: it.id,
      recurrenceId: I('2026-12-06T09:00:00Z'),
      kind: 'override',
      revision: 0,
      override: { temporal: moment('2026-12-06T15:00:00Z') },
    };
    expect(at(run([it], [], [ex]))).toEqual(['2026-12-05T08:45:00Z', '2026-12-06T14:45:00Z']);
  });
  it('sorts across items', () => {
    const a = makeItem({ id: itemId(1), temporal: moment('2026-12-06T09:00:00Z') });
    const b = makeItem({ id: itemId(2), temporal: moment('2026-12-05T09:00:00Z') });
    expect(run([a, b]).map((x) => x.itemId)).toEqual([itemId(2), itemId(1)]);
  });
  it('invalid recurrence surfaces as an error', () => {
    const it = makeItem({ recurrence: { kind: 'rule', rrule: 'NOPE' } });
    expect(
      computeFireTimes({
        items: [it],
        exceptions: [],
        alerts: [],
        policy: defaultAlertPolicy,
        window: W,
        clock,
      }).ok,
    ).toBe(false);
  });
});

describe('dedupe keys', () => {
  it('are stable per occurrence+minute and differ otherwise', () => {
    const a = run([makeItem({ id: itemId(1) })])[0];
    const a2 = run([makeItem({ id: itemId(1) })])[0];
    const b = run([makeItem({ id: itemId(2) })])[0];
    expect(a?.dedupeKey).toBe(a2?.dedupeKey);
    expect(a?.dedupeKey).not.toBe(b?.dedupeKey);
    expect(a?.dedupeKey).toMatch(/^[0-9a-f]{14}$/);
  });
});
