/**
 * The 16 item/directory colours (prompt 03 §2.7). Each has, per theme: block fill, block border,
 * chip dot and text-on-fill. Every text-on-fill pair must pass 4.5:1 and every border/dot 3:1
 * against the surfaces it sits on (pairs.ts; CI-checked).
 *
 * The colour is never the only cue (type glyphs, patterns and labels carry meaning); the names
 * below are what screen readers and the colour picker announce.
 */
import { oklch, toHex } from './color.ts';
import type { ThemeName } from './semantic.ts';

export const ITEM_COLOR_IDS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'pink',
  'brown',
  'graphite',
] as const;
export type ItemColorId = (typeof ITEM_COLOR_IDS)[number];

/** OKLCH hue and chroma scale per colour (brown and graphite are deliberately muted). */
const HUES: Record<ItemColorId, { hue: number; chroma: number }> = {
  red: { hue: 25, chroma: 1 },
  orange: { hue: 48, chroma: 1 },
  amber: { hue: 72, chroma: 1 },
  yellow: { hue: 98, chroma: 1 },
  lime: { hue: 125, chroma: 1 },
  green: { hue: 150, chroma: 1 },
  teal: { hue: 180, chroma: 0.9 },
  cyan: { hue: 212, chroma: 0.9 },
  sky: { hue: 238, chroma: 1 },
  blue: { hue: 262, chroma: 1 },
  indigo: { hue: 280, chroma: 1 },
  violet: { hue: 298, chroma: 1 },
  purple: { hue: 318, chroma: 1 },
  pink: { hue: 350, chroma: 1 },
  brown: { hue: 55, chroma: 0.45 },
  graphite: { hue: 255, chroma: 0.12 },
};

/** The four parts of an item colour. */
export const ITEM_COLOR_PARTS = ['fill', 'border', 'dot', 'text'] as const;
export type ItemColorPart = (typeof ITEM_COLOR_PARTS)[number];

/** OKLCH lightness and chroma of each part, per theme. */
const RECIPE: Record<ThemeName, Record<ItemColorPart, { l: number; c: number }>> = {
  light: {
    fill: { l: 0.93, c: 0.045 },
    border: { l: 0.54, c: 0.16 },
    dot: { l: 0.58, c: 0.17 },
    text: { l: 0.3, c: 0.07 },
  },
  dark: {
    fill: { l: 0.32, c: 0.07 },
    border: { l: 0.74, c: 0.14 },
    dot: { l: 0.76, c: 0.14 },
    text: { l: 0.96, c: 0.02 },
  },
};

export type ItemColorSet = Readonly<Record<ItemColorPart, string>>;

/** Every item colour as hex, per theme. */
export const ITEM_COLORS: Readonly<Record<ThemeName, Readonly<Record<ItemColorId, ItemColorSet>>>> =
  (() => {
    const out = { light: {}, dark: {} } as Record<ThemeName, Record<ItemColorId, ItemColorSet>>;
    for (const theme of ['light', 'dark'] as const) {
      for (const id of ITEM_COLOR_IDS) {
        const { hue, chroma } = HUES[id];
        const part = (p: ItemColorPart): string => {
          const r = RECIPE[theme][p];
          return toHex(oklch(r.l, r.c * chroma, hue));
        };
        out[theme][id] = {
          fill: part('fill'),
          border: part('border'),
          dot: part('dot'),
          text: part('text'),
        };
      }
    }
    return out;
  })();
