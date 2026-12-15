import {
  addDays,
  dateInZone,
  instantFromEpochMs,
  startOfDay,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '@kalends/core';
import { ITEM_COLOR_HEX, ITEM_COLOR_IDS, type ItemColorId } from '@kalends/ui-kit';

export const nowInstant = (): Instant => instantFromEpochMs(Date.now());
export const todayIn = (zone: IanaZone): PlainDate => dateInZone(nowInstant(), zone);

/** The instants a range of whole days covers in `zone` (half-open). */
export function windowOf(
  start: PlainDate,
  days: number,
  zone: IanaZone,
): { start: Instant; end: Instant } {
  return { start: startOfDay(start, zone), end: startOfDay(addDays(start, days), zone) };
}

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** The kit palette colour closest to an arbitrary hex colour (items carry hex; the kit has 16 ids). */
export function nearestColorId(hex: string | undefined): ItemColorId | undefined {
  if (hex === undefined || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const [r, g, b] = hexToRgb(hex);
  let best: ItemColorId | undefined;
  let bestD = Infinity;
  for (const id of ITEM_COLOR_IDS) {
    const [pr, pg, pb] = hexToRgb(ITEM_COLOR_HEX.light[id].dot);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

const FALLBACK_COLORS = ITEM_COLOR_IDS.filter((c) => c !== 'graphite' && c !== 'brown');

/** A stable palette colour for something with no colour of its own (a directory id, say). */
export function fallbackColor(key: string): ItemColorId {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return FALLBACK_COLORS[h % FALLBACK_COLORS.length] ?? 'blue';
}

export const hexOfColor = (id: ItemColorId): string => ITEM_COLOR_HEX.light[id].dot;
