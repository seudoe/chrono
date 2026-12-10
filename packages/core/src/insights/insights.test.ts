import { describe, expect, it } from 'vitest';
import { I, UTCZ, interval, itemId, makeItem, moment, period } from '../../test/fixtures.js';
import type { Item } from '../model/item.js';
import { findInsights, todayAt, type InsightEntry, type InsightInput } from './insights.js';

const NOW = I('2026-12-07T08:00:00Z'); // a Monday
const item = (n: number, over: Partial<Item> = {}): Item =>
  makeItem({ id: itemId(n), title: `Item ${String(n)}`, ...over });
const run = (entries: InsightEntry[], more: Partial<InsightInput> = {}) =>
  findInsights({ entries, trackers: [], now: NOW, zone: UTCZ, ...more });
const of = (...items: Item[]): InsightEntry[] => items.map((i) => ({ item: i }));
const kinds = (entries: InsightEntry[], more: Partial<InsightInput> = {}) =>
  run(entries, more).map((i) => i.kind);

const meeting = (n: number, from: string, to: string, over: Partial<Item> = {}): Item =>
  item(n, { temporal: interval(`2026-12-${from}:00Z`, `2026-12-${to}:00Z`), ...over });
const deadline = (n: number, at: string, over: Partial<Item> = {}): Item =>
  item(n, {
    semanticType: 'deadline',
    temporal: moment(`2026-12-${at}:00Z`),
    availability: 'free',
    ...over,
  });

describe('findInsights', () => {
  it('finds overlaps, but not back-to-back, free, past or all-day items', () => {
    const a = meeting(1, '08T10:00', '08T11:00');
    expect(kinds(of(a, meeting(2, '08T10:30', '08T12:00')))).toEqual(['conflict']);
    expect(kinds(of(a, meeting(2, '08T11:00', '08T12:00')))).toEqual([]);
    expect(kinds(of(a, meeting(2, '08T10:30', '08T12:00', { availability: 'free' })))).toEqual([]);
    expect(kinds(of(a, item(3, { temporal: period('2026-12-08', '2026-12-09') })))).toEqual([]);
    expect(
      kinds(of(meeting(1, '01T10:00', '01T11:00'), meeting(2, '01T10:00', '01T11:00'))),
    ).toEqual([]);
  });

  it('offers to complete overdue tasks and leaves finished ones alone', () => {
    const [found] = run(of(deadline(1, '06T09:00', { priority: 3 })));
    expect(found).toMatchObject({
      kind: 'overdue',
      severity: 'high',
      action: { kind: 'complete', itemId: itemId(1) },
    });
    expect(kinds(of(deadline(1, '06T09:00', { status: 'completed' })))).toEqual([]);
  });

  it('groups three deadlines within two days once', () => {
    const three = of(deadline(1, '09T09:00'), deadline(2, '09T20:00'), deadline(3, '10T09:00'));
    expect(run(three).filter((i) => i.kind === 'deadline_cluster')).toHaveLength(1);
    expect(kinds(three.slice(0, 2))).toEqual([]);
  });

  it('proposes a free hour before an exam, unless preparation is already there', () => {
    const exam = meeting(1, '10T10:00', '10T12:00', { tags: ['exam'] });
    const [found] = run(of(exam));
    expect(found?.action).toMatchObject({
      kind: 'create_prep',
      start: '2026-12-10T09:00:00Z',
      end: '2026-12-10T10:00:00Z',
    });
    expect(kinds(of(exam, meeting(2, '09T14:00', '09T15:00', { title: 'Revise notes' })))).toEqual(
      [],
    );
    expect(kinds(of(exam), { disabled: ['missing_prep'] })).toEqual([]);
  });

  it('flags a day that is too full', () => {
    expect(kinds(of(meeting(1, '08T07:00', '08T18:00')))).toEqual(['overloaded_day']);
    expect(kinds(of(meeting(1, '08T09:00', '08T18:00')))).toEqual([]);
  });

  it('notices a tracker nobody touched', () => {
    const tracker = item(9, {
      semanticType: 'tracker',
      updatedAt: I('2026-11-01T00:00:00Z'),
      temporal: period('2026-11-01', '2027-02-01'),
    });
    expect(kinds([], { trackers: [{ tracker, linked: [] }] })).toEqual(['stale_tracker']);
  });

  it('notices a habit slipping', () => {
    const days = ['2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03'];
    const entries = days.map((d, i) => ({
      recurrenceId: d,
      item: item(5, {
        semanticType: 'task',
        status: i === 0 ? 'completed' : 'cancelled',
        temporal: period(d, d.slice(0, 8) + String(Number(d.slice(8)) + 1).padStart(2, '0')),
      }),
    }));
    expect(kinds(entries)).toContain('habit_drop');
  });

  it('keeps the id and changes the stamp when an item changes', () => {
    const [a] = run(of(deadline(1, '06T09:00')));
    const [b] = run(of(deadline(1, '06T09:00', { revision: 1 })));
    expect(a?.id).toBe(b?.id);
    expect(a?.stamp).not.toBe(b?.stamp);
  });

  it('finds the time of the briefing', () => {
    expect(todayAt(NOW, UTCZ, '07:30')).toBe('2026-12-07T07:30:00Z');
    expect(todayAt(NOW, UTCZ, 'seven')).toBeUndefined();
  });
});
