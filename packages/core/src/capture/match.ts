/** Where a capture should go, and whether it is already in the calendar. */
import type { ItemTemporal } from '../model/item.js';
import type { IanaZone, PlainDate } from '../time/time.js';
import { dateInZone } from '../time/time.js';

const bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The folder `hint` names: the whole path first, then a folder name that is the only one. */
export function matchFolder<T extends { readonly path: string }>(
  hint: string,
  folders: readonly T[],
): T | undefined {
  const parts = (path: string): string[] =>
    path
      .split(/[/\\>]/)
      .map(bare)
      .filter(Boolean);
  const wanted = parts(hint);
  const last = wanted.at(-1);
  if (last === undefined) return undefined;
  const whole = folders.find((f) => parts(f.path).join('/') === wanted.join('/'));
  if (whole !== undefined || wanted.length > 1) return whole;
  const named = folders.filter((f) => parts(f.path).at(-1) === last);
  return named.length === 1 ? named[0] : undefined;
}

const words = (title: string): Set<string> =>
  new Set(title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

const alike = (a: string, b: string): boolean => {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  // Most words in common, or every word of the shorter title when it has at least two.
  const small = Math.min(x.size, y.size);
  return shared / (x.size + y.size - shared) >= 0.6 || (small >= 2 && shared === small);
};

const dayOf = (t: ItemTemporal, zone: IanaZone): PlainDate =>
  t.shape === 'calendar_period'
    ? t.startDate
    : dateInZone(t.shape === 'moment' ? t.at : t.start, zone);

/** The first existing item on the same day with much the same title. */
export function findDuplicate<
  T extends { readonly title: string; readonly temporal: ItemTemporal },
>(
  draft: { readonly title: string; readonly temporal: ItemTemporal },
  existing: readonly T[],
  zone: IanaZone,
): T | undefined {
  const day = dayOf(draft.temporal, zone);
  return existing.find((e) => dayOf(e.temporal, zone) === day && alike(draft.title, e.title));
}
