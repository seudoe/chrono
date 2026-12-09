import { describe, expect, it } from 'vitest';
import {
  I,
  NY,
  UTCZ,
  dirId,
  interval,
  makeDir,
  makeItem,
  moment,
  period,
} from '../../test/fixtures.js';
import type { Duration } from '../time/index.js';
import { treeOf } from '../tree/index.js';
import {
  counters,
  isPending,
  selectionClosure,
  temporalState,
  trackerProgress,
  urgency,
} from './index.js';
import type { Item } from '../model/index.js';

const NOW = I('2026-12-05T12:00:00Z');

describe('temporalState', () => {
  const st = (i: Partial<Item>, zone = UTCZ) => temporalState(makeItem(i), NOW, zone);
  it('moments are upcoming or past', () => {
    expect(st({ temporal: moment('2026-12-05T13:00:00Z') }).state).toBe('upcoming');
    expect(st({ temporal: moment('2026-12-05T12:00:00Z') }).state).toBe('past');
  });
  it('intervals: upcoming, ongoing, past (end exclusive)', () => {
    expect(st({ temporal: interval('2026-12-05T13:00:00Z', '2026-12-05T14:00:00Z') }).state).toBe(
      'upcoming',
    );
    expect(st({ temporal: interval('2026-12-05T11:00:00Z', '2026-12-05T13:00:00Z') }).state).toBe(
      'ongoing',
    );
    expect(st({ temporal: interval('2026-12-05T11:00:00Z', '2026-12-05T12:00:00Z') }).state).toBe(
      'past',
    );
  });
  it('calendar periods use the viewer zone', () => {
    const p = period('2026-12-06', '2026-12-07');
    expect(st({ temporal: p }).state).toBe('upcoming');
    expect(temporalState(makeItem({ temporal: p }), I('2026-12-06T03:00:00Z'), NY).state).toBe(
      'upcoming',
    );
    expect(temporalState(makeItem({ temporal: p }), I('2026-12-06T06:00:00Z'), NY).state).toBe(
      'ongoing',
    );
    expect(st({ temporal: period('2026-12-01', '2026-12-05') }).state).toBe('past');
    expect(st({ temporal: period('2026-12-01', '2026-12-06') }).state).toBe('ongoing');
  });
  it('overdue: deadline/task, pending, past', () => {
    const past = moment('2026-12-04T00:00:00Z');
    expect(st({ semanticType: 'deadline', temporal: past }).overdue).toBe(true);
    expect(st({ semanticType: 'task', temporal: past, status: 'in_progress' }).overdue).toBe(true);
    expect(st({ semanticType: 'task', temporal: past, status: 'completed' }).overdue).toBe(false);
    expect(st({ semanticType: 'event', temporal: past }).overdue).toBe(false);
    expect(st({ semanticType: 'deadline', temporal: moment('2026-12-06T00:00:00Z') }).overdue).toBe(
      false,
    );
    expect(isPending('missed')).toBe(false);
  });
});

describe('counters', () => {
  const tree = treeOf([makeDir(1, null, 'Work'), makeDir(2, 1, 'Sub'), makeDir(3, null, 'Home')]);
  const items = [
    makeItem({
      directoryId: dirId(2),
      temporal: interval('2026-12-05T11:00:00Z', '2026-12-05T13:00:00Z'),
    }), // now + today
    makeItem({
      directoryId: dirId(3),
      temporal: interval('2026-12-05T11:00:00Z', '2026-12-05T13:00:00Z'),
    }), // other dir
    makeItem({
      directoryId: dirId(1),
      semanticType: 'deadline',
      temporal: moment('2026-12-08T10:00:00Z'),
    }), // upcoming
    makeItem({
      directoryId: dirId(1),
      semanticType: 'deadline',
      temporal: moment('2026-12-20T10:00:00Z'),
    }), // too far
    makeItem({
      directoryId: dirId(1),
      semanticType: 'task',
      status: 'in_progress',
      temporal: moment('2026-12-01T10:00:00Z'),
    }), // active + overdue
    makeItem({
      directoryId: null,
      semanticType: 'tracker',
      temporal: period('2026-12-01', '2027-01-01'),
    }), // active + now + today
    makeItem({
      directoryId: dirId(1),
      status: 'cancelled',
      temporal: interval('2026-12-05T11:00:00Z', '2026-12-05T13:00:00Z'),
    }),
  ];
  it('all directories', () => {
    expect(counters(items, 'all', NOW, UTCZ)).toEqual({
      happeningNow: 3,
      activeCommitments: 2,
      upcomingDeadlines: 1,
      overdue: 1,
      today: 3,
    });
  });
  it('restricted to a selection with descendants; root toggle', () => {
    const sel = selectionClosure(tree, [dirId(1)], false);
    expect(counters(items, sel, NOW, UTCZ)).toMatchObject({
      happeningNow: 1,
      activeCommitments: 1,
      today: 1,
    });
    const withRoot = selectionClosure(tree, [dirId(1)], true);
    expect(counters(items, withRoot, NOW, UTCZ).activeCommitments).toBe(2);
  });
  it('horizon is configurable; all-day deadlines count on their date', () => {
    expect(counters(items, 'all', NOW, UTCZ, { deadlineHorizonDays: 30 }).upcomingDeadlines).toBe(
      2,
    );
    const d = [
      makeItem({ semanticType: 'deadline', temporal: period('2026-12-06', '2026-12-07') }),
    ];
    expect(counters(d, 'all', NOW, UTCZ).upcomingDeadlines).toBe(1);
  });
  it('an interval ending at midnight is not on the next day', () => {
    const night = [
      makeItem({ temporal: interval('2026-12-04T22:00:00Z', '2026-12-05T00:00:00Z') }),
    ];
    expect(counters(night, 'all', NOW, UTCZ).today).toBe(0);
    const spans = [
      makeItem({ temporal: interval('2026-12-04T22:00:00Z', '2026-12-05T02:00:00Z') }),
    ];
    expect(counters(spans, 'all', NOW, UTCZ).today).toBe(1);
    const tomorrow = [makeItem({ temporal: moment('2026-12-06T01:00:00Z') })];
    expect(counters(tomorrow, 'all', NOW, UTCZ).today).toBe(0);
    const per = [makeItem({ temporal: period('2026-12-01', '2026-12-05') })];
    expect(counters(per, 'all', NOW, UTCZ).today).toBe(0);
  });
});

describe('urgency (table)', () => {
  const mk = (p: 0 | 1 | 2 | 3 | 4, at: string, extra: Partial<Item> = {}) =>
    urgency(
      makeItem({ priority: p, semanticType: 'deadline', temporal: moment(at), ...extra }),
      NOW,
    );
  const cases: [string, 0 | 1 | 2 | 3 | 4, string, number, string][] = [
    ['none, far', 0, '2027-02-01T00:00:00Z', 0, 'none'],
    ['normal, a week', 2, '2026-12-11T00:00:00Z', 30, 'later'],
    ['normal, 2 days', 2, '2026-12-07T00:00:00Z', 40, 'later'],
    ['high, today', 3, '2026-12-05T20:00:00Z', 65, 'soon'],
    ['high, in 30 min', 3, '2026-12-05T12:30:00Z', 75, 'immediate'],
    ['critical, late', 4, '2026-12-01T00:00:00Z', 90, 'immediate'],
    ['low, tomorrow', 1, '2026-12-06T10:00:00Z', 40, 'later'],
  ];
  it.each(cases)('%s', (_n, p, at, score, bucket) => {
    expect(mk(p, at)).toEqual({ score, bucket });
  });
  it('closed items score 0; in progress adds 5; effort over time left adds 10; clamps at 100', () => {
    expect(mk(4, '2026-12-05T12:30:00Z', { status: 'completed' })).toEqual({
      score: 0,
      bucket: 'none',
    });
    expect(mk(2, '2026-12-11T00:00:00Z', { status: 'in_progress' }).score).toBe(35);
    expect(mk(2, '2026-12-05T20:00:00Z', { estimatedEffort: 'PT10H' as Duration }).score).toBe(60);
    expect(mk(2, '2026-12-05T20:00:00Z', { estimatedEffort: 'PT1H' as Duration }).score).toBe(50);
    expect(mk(2, '2026-12-05T20:00:00Z', { estimatedEffort: 'P1M' as Duration }).score).toBe(50);
    expect(
      mk(4, '2026-12-05T12:30:00Z', { status: 'in_progress', estimatedEffort: 'PT10H' as Duration })
        .score,
    ).toBe(100);
  });
  it('events and periods score by start', () => {
    expect(
      urgency(makeItem({ priority: 2, temporal: moment('2026-12-05T12:30:00Z') }), NOW).score,
    ).toBe(60);
    expect(
      urgency(
        makeItem({
          priority: 2,
          temporal: interval('2026-12-05T12:30:00Z', '2026-12-05T13:30:00Z'),
        }),
        NOW,
      ).score,
    ).toBe(60);
    expect(
      urgency(makeItem({ priority: 2, temporal: period('2026-12-05', '2026-12-06') }), NOW).score,
    ).toBe(20);
  });
});

describe('trackerProgress', () => {
  const tracker = makeItem({ semanticType: 'tracker', updatedAt: I('2026-11-01T00:00:00Z') });
  it('counts, finds the next item and the staleness', () => {
    const linked = [
      makeItem({
        status: 'completed',
        updatedAt: I('2026-12-01T12:00:00Z'),
        temporal: moment('2026-11-20T00:00:00Z'),
      }),
      makeItem({ status: 'cancelled', updatedAt: I('2026-12-04T00:00:00Z') }),
      makeItem({
        status: 'planned',
        updatedAt: I('2026-11-30T00:00:00Z'),
        temporal: moment('2026-12-20T00:00:00Z'),
      }),
      makeItem({
        status: 'planned',
        updatedAt: I('2026-11-30T00:00:00Z'),
        temporal: interval('2026-12-10T00:00:00Z', '2026-12-10T01:00:00Z'),
      }),
      makeItem({
        status: 'planned',
        updatedAt: I('2026-11-30T00:00:00Z'),
        temporal: period('2026-12-15', '2026-12-16'),
      }),
    ];
    const p = trackerProgress(tracker, linked, NOW);
    expect(p.total).toBe(4);
    expect(p.completed).toBe(1);
    expect(p.nextItem?.temporal).toMatchObject({ shape: 'interval' });
    expect(p.staleDays).toBe(1); // the newest change is Dec 4 00:00, 1.5 days before now
  });
  it('uses the tracker itself when nothing is linked', () => {
    const p = trackerProgress(tracker, [], NOW);
    expect(p).toEqual({ total: 0, completed: 0, staleDays: 34 });
  });
});
