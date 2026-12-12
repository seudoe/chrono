import { describe, expect, it } from 'vitest';
import { fitByPriority } from './fit.js';

describe('fitByPriority', () => {
  const items = [
    { id: 'a', width: 50, priority: 1 },
    { id: 'b', width: 50, priority: 3 },
    { id: 'c', width: 50, priority: 2 },
  ];

  it('keeps everything when it fits, without reserving the More button', () => {
    expect([...fitByPriority(items, 150, 30)]).toEqual(['a', 'b', 'c']);
  });

  it('drops the lowest priorities first and reserves the More button', () => {
    expect([...fitByPriority(items, 140, 30)].sort()).toEqual(['b', 'c']);
    expect([...fitByPriority(items, 90, 30)]).toEqual(['b']);
    expect(fitByPriority(items, 20, 30).size).toBe(0);
  });

  it('breaks ties by original order and skips items that do not fit', () => {
    const tie = [
      { id: 'x', width: 80, priority: 0 },
      { id: 'y', width: 20, priority: 0 },
      { id: 'z', width: 20, priority: 0 },
    ];
    expect([...fitByPriority(tie, 110, 10)]).toEqual(['x', 'y']);
    expect([...fitByPriority(tie, 60, 10)]).toEqual(['y', 'z']);
  });
});
