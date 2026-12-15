/**
 * Primitive layer (UI-guide §28): raw palette values with no meaning attached. Components never
 * use these directly; semantic roles (semantic.ts) pick from them per theme.
 *
 * Ramps are generated in OKLCH so a step means the same lightness in every hue (blue.700 and
 * red.700 look equally dark). Out-of-gamut steps lose chroma, never lightness or hue.
 */
import { oklch, toHex } from './color.ts';

/** Ramp steps, light to dark. 960–990 exist for dark-theme surfaces. */
export const STEPS = [
  50, 100, 150, 200, 300, 400, 500, 600, 700, 800, 850, 900, 935, 950, 960, 975, 990,
] as const;
export type Step = (typeof STEPS)[number];

/** OKLCH lightness of each step. */
const LIGHTNESS: Record<Step, number> = {
  50: 0.975,
  100: 0.95,
  150: 0.925,
  200: 0.9,
  300: 0.83,
  400: 0.74,
  500: 0.65,
  600: 0.56,
  700: 0.48,
  800: 0.4,
  850: 0.36,
  900: 0.32,
  935: 0.27,
  950: 0.25,
  960: 0.225,
  975: 0.2,
  990: 0.175,
};

/** Fraction of the family's peak chroma used at each step (vivid in the middle, calm at the ends). */
const CHROMA_SHAPE: Record<Step, number> = {
  50: 0.12,
  100: 0.22,
  150: 0.32,
  200: 0.42,
  300: 0.65,
  400: 0.85,
  500: 1,
  600: 1,
  700: 0.95,
  800: 0.85,
  850: 0.78,
  900: 0.7,
  935: 0.52,
  950: 0.55,
  960: 0.5,
  975: 0.45,
  990: 0.4,
};

/** Palette families: OKLCH hue (degrees) and peak chroma. */
export const FAMILIES = {
  neutral: { hue: 268, chroma: 0.032 },
  /** Dark-theme surfaces: a deep slate with a clear blue-violet tint, so panels read as colour and not black. */
  gray: { hue: 268, chroma: 0.07 },
  blue: { hue: 262, chroma: 0.2 },
  violet: { hue: 295, chroma: 0.2 },
  red: { hue: 25, chroma: 0.2 },
  amber: { hue: 70, chroma: 0.17 },
  green: { hue: 150, chroma: 0.16 },
} as const;
export type Family = keyof typeof FAMILIES;

/** `family.step` names, e.g. `blue.700`. */
export type PrimitiveName = `${Family}.${Step}` | 'white' | 'black';

function buildRamp(hue: number, peak: number): Record<Step, string> {
  const out = {} as Record<Step, string>;
  for (const step of STEPS)
    out[step] = toHex(oklch(LIGHTNESS[step], peak * CHROMA_SHAPE[step], hue));
  return out;
}

/** Every primitive colour as `#rrggbb`. */
export const PRIMITIVES: Readonly<Record<PrimitiveName, string>> = (() => {
  const out: Record<string, string> = { white: '#ffffff', black: '#000000' };
  for (const [family, { hue, chroma }] of Object.entries(FAMILIES)) {
    for (const [step, hex] of Object.entries(buildRamp(hue, chroma)))
      out[`${family}.${step}`] = hex;
  }
  return out as Record<PrimitiveName, string>;
})();
