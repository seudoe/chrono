import { describe, expect, it } from 'vitest';
import { createRanker, foldText, fuzzyMatch, rankItems } from './fuzzy.js';

describe('fuzzyMatch', () => {
  it('matches subsequences case- and accent-insensitively, with ranges in the original text', () => {
    expect(fuzzyMatch('crev', 'Create event')?.ranges).toEqual([
      [0, 2],
      [7, 9],
    ]);
    expect(fuzzyMatch('cafe', 'Café opening')?.ranges).toEqual([[0, 4]]);
    expect(fuzzyMatch('xyz', 'Create event')).toBeNull();
    expect(fuzzyMatch('toolongquery', 'short')).toBeNull();
    expect(fuzzyMatch('  ', 'anything')).toEqual({ score: 0, ranges: [] });
  });

  it('prefers word starts, consecutive runs and earlier, shorter matches', () => {
    const score = (q: string, t: string) => fuzzyMatch(q, t)?.score ?? -1;
    expect(score('ne', 'New event')).toBeGreaterThan(score('ne', 'Planet'));
    expect(score('open', 'Open')).toBeGreaterThan(score('open', 'Open recent'));
    expect(score('tw', 'Toggle week numbers')).toBeGreaterThan(score('tw', 'Set two'));
    // camelCase boundaries count as word starts.
    expect(fuzzyMatch('wn', 'showWeekNumbers')?.ranges).toEqual([
      [4, 5],
      [8, 9],
    ]);
  });

  it('folds one char per char so indices map back', () => {
    expect(foldText('ÀÉÎõü')).toBe('aeiou');
    expect(foldText('Straße').length).toBe('Straße'.length);
  });
});

describe('rankItems', () => {
  const items = [
    { id: 'a', label: 'Open settings' },
    { id: 'b', label: 'Open recent' },
    { id: 'c', label: 'Toggle sidebar', keywords: ['panel'] },
    { id: 'd', label: 'Open' },
  ];

  it('puts recent items first for an empty query', () => {
    expect(rankItems(items, '', ['c', 'b']).map((r) => r.item.id)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('ranks by score with a recency boost, and matches keywords without ranges', () => {
    expect(rankItems(items, 'open').map((r) => r.item.id)).toEqual(['d', 'b', 'a']);
    expect(rankItems(items, 'open', ['a'])[0]?.item.id).toBe('a');
    const kw = rankItems(items, 'panel');
    expect(kw.map((r) => r.item.id)).toEqual(['c']);
    expect(kw[0]?.ranges).toEqual([]);
  });

  // Timing is gated by the 10 000-command perf story (N27); this checks scale and correctness.
  it('ranks 10 000 items', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => ({
      id: String(i),
      label: `Command number ${String(i)} toggles something`,
    }));
    const r = rankItems(many, 'cnts');
    expect(r).toHaveLength(10_000);
    expect(rankItems(many, 'number 9999')[0]?.item.id).toBe('9999');
  });

  it('ignores whitespace in the query, so highlights never cover spaces', () => {
    const m = fuzzyMatch('shw ftr', 'Show feature');
    expect(m?.ranges).toEqual([
      [0, 2],
      [3, 4],
      [5, 6],
      [8, 9],
      [10, 11],
    ]);
  });
});

describe('createRanker', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: String(i),
    label: `${['Show', 'Open', 'Toggle'][i % 3] ?? ''} feature ${String(i)}`,
    keywords: [`group ${String(i % 7)}`],
  }));

  it('matches rankItems while narrowing, widening and changing recents', () => {
    const rank = createRanker<(typeof items)[number]>();
    const ids = (r: readonly { item: { id: string } }[]) => r.map((x) => x.item.id);
    for (const q of ['s', 'sh', 'shw f', 'shw ft 1', 'shw', '', 'grp 3', 'x', 'shw ft 12']) {
      expect(ids(rank(items, q))).toEqual(ids(rankItems(items, q)));
    }
    expect(ids(rank(items, 'tgl', ['5', '2']))).toEqual(ids(rankItems(items, 'tgl', ['5', '2'])));
    expect(ids(rank(items, '', ['5']))[0]).toBe('5');
  });
});
