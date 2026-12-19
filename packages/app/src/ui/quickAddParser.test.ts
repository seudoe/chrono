import { describe, expect, it } from 'vitest';
import type { Directory, IanaZone } from '@synqroy/core';
import { matchDirectory, parseQuickAdd } from './quickAddParser.js';

const dir = (id: string, name: string, parentId: string | null): Directory =>
  ({ id, name, parentId }) as unknown as Directory;
const dirs = [
  dir('a', 'Career', null),
  dir('b', 'Internships', 'a'),
  dir('c', 'Internships', 'd'),
  dir('d', 'School', null),
];
const ctx = {
  zone: 'UTC' as IanaZone,
  now: Date.parse('2026-12-09T10:00:00Z'),
  directories: dirs,
};

describe('quick add', () => {
  it('parses time range, tag, priority and directory', () => {
    const r = parseQuickAdd('Interview tomorrow 4pm-5pm #career !high in:Career/Internships', ctx);
    expect(r.title).toBe('Interview');
    expect(r.tags).toEqual(['career']);
    expect(r.priority).toBe(3);
    expect(r.directoryId).toBe('b');
    expect(r.temporal?.shape).toBe('interval');
    if (r.temporal?.shape === 'interval') {
      expect(r.temporal.start).toBe('2026-12-10T16:00:00Z');
      expect(r.temporal.end).toBe('2026-12-10T17:00:00Z');
    }
  });
  it('type prefixes make deadlines moments', () => {
    const r = parseQuickAdd('deadline: Submit report friday 5pm', ctx);
    expect(r.semanticType).toBe('deadline');
    expect(r.temporal?.shape).toBe('moment');
  });
  it('date without time is an all-day period', () => {
    const r = parseQuickAdd('Conference on 15 December', ctx);
    expect(r.temporal?.shape).toBe('calendar_period');
  });
  it('asks instead of guessing an ambiguous directory', () => {
    const r = parseQuickAdd('Study in:Internships', ctx);
    expect(r.directoryId).toBeNull();
    expect(r.ambiguities).toHaveLength(1);
    expect(r.ambiguities[0]?.options.map((d) => d.id).sort()).toEqual(['b', 'c']);
  });
  it('reports an unknown directory and keeps plain titles', () => {
    const r = parseQuickAdd('Plain title in:Nowhere', ctx);
    expect(r.unknownDirectory).toBe('Nowhere');
    expect(r.title).toBe('Plain title');
    expect(r.temporal).toBeUndefined();
  });
  it('matches full paths exactly', () => {
    expect(matchDirectory('school/internships', dirs).map((d) => d.id)).toEqual(['c']);
  });
});
