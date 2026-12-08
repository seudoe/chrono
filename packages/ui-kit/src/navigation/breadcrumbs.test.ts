import { describe, expect, it } from 'vitest';
import { foldCrumbs } from './Breadcrumbs.js';

const path = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), label: `Folder ${String(i)}` }));

describe('foldCrumbs', () => {
  it('shows short paths whole', () => {
    expect(foldCrumbs(path(4), 4).map((s) => s.kind)).toEqual(['crumb', 'crumb', 'crumb', 'crumb']);
  });

  it('keeps the first and the last segments and folds the middle', () => {
    const shown = foldCrumbs(path(7), 4);
    expect(shown.map((s) => (s.kind === 'crumb' ? s.crumb.id : s.crumbs.map((c) => c.id)))).toEqual(
      ['0', ['1', '2', '3', '4'], '5', '6'],
    );
  });

  it('never shows fewer than first, fold and current', () => {
    const shown = foldCrumbs(path(5), 1);
    expect(shown.map((s) => (s.kind === 'crumb' ? s.crumb.id : 'fold'))).toEqual([
      '0',
      'fold',
      '4',
    ]);
  });
});
