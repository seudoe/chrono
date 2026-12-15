import type { Directory } from '@kalends/core';
import { describe, expect, it } from 'vitest';
import { folderLook, itemLook } from './folderLook.js';
import { fallbackColor, hexOfColor } from './time.js';

const dir = (id: string, parentId: string | null, extra: object = {}) =>
  ({ id, parentId, name: id, ...extra }) as unknown as Directory;

const all = new Map(
  [
    dir('top', null, { color: hexOfColor('yellow') }),
    dir('child', 'top'),
    dir('own', 'top', { color: hexOfColor('green') }),
    dir('plain', null),
    dir('under', 'plain'),
    dir('changed', null, {
      color: hexOfColor('yellow'),
      shades: { done: { color: hexOfColor('amber'), strength: 'full' } },
    }),
  ].map((d) => [String(d.id), d]),
);

describe('the colour of a directory', () => {
  it('is its own, else the one above it', () => {
    expect(folderLook(all, 'child').color).toBe('yellow');
    expect(folderLook(all, 'own').color).toBe('green');
    expect(folderLook(all, 'under').color).toBe(fallbackColor('plain'));
    expect(folderLook(all, null).color).toBe(fallbackColor('inbox'));
  });

  it('gets weaker as an item is finished or dropped', () => {
    const look = folderLook(all, 'top');
    expect(itemLook(look, 'planned')).toEqual({ color: 'yellow' });
    expect(itemLook(look, 'completed')).toEqual({ color: 'yellow', shade: 'pale' });
    expect(itemLook(look, 'cancelled')).toEqual({ color: 'yellow', shade: 'faint' });
    expect(itemLook(look, 'missed')).toEqual({ color: 'yellow', missed: true });
  });

  it('takes what the person changed, but never over an item own colour', () => {
    const look = folderLook(all, 'changed');
    expect(itemLook(look, 'completed')).toEqual({ color: 'amber' });
    expect(itemLook(look, 'planned')).toEqual({ color: 'yellow' });
    expect(itemLook(look, 'completed', hexOfColor('red'))).toEqual({ color: 'red' });
  });
});
