/**
 * Colour math for the token pipeline: OKLCH → sRGB (with gamut mapping by chroma reduction),
 * alpha compositing and the WCAG 2.x contrast ratio.
 *
 * Palettes are *designed* in OKLCH (even lightness steps across hues), but every accessibility
 * claim is *measured* on the final sRGB values after compositing (UI-guide §10): OKLCH lightness
 * alone never decides a pass.
 */

/** An sRGB colour, channels 0–1, with alpha 0–1. */
export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Linear-light sRGB channel → gamma-encoded. */
function encode(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
}

/** Gamma-encoded sRGB channel → linear light. */
function decode(x: number): number {
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

/** OKLCH (L 0–1, C ≥ 0, h in degrees) → linear sRGB, possibly out of gamut. */
function oklchToLinear(l: number, c: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const EPS = 1e-6;
const inGamut = (rgb: readonly number[]): boolean => rgb.every((x) => x >= -EPS && x <= 1 + EPS);

/**
 * The sRGB colour for an OKLCH coordinate. Out-of-gamut colours keep their lightness and hue
 * and lose chroma (binary search), which is how CSS Color 4 recommends mapping for UI palettes.
 */
export function oklch(l: number, c: number, h: number): Rgba {
  let lo = 0;
  let hi = c;
  let rgb = oklchToLinear(l, c, h);
  if (!inGamut(rgb)) {
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(l, mid, h))) lo = mid;
      else hi = mid;
    }
    rgb = oklchToLinear(l, lo, h);
  }
  return {
    r: clamp01(encode(rgb[0])),
    g: clamp01(encode(rgb[1])),
    b: clamp01(encode(rgb[2])),
    a: 1,
  };
}

/** Parses `#rgb`, `#rrggbb` or `#rrggbbaa`. */
export function parseHex(hex: string): Rgba {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`Not a hex colour: ${hex}`);
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  const byte = (i: number): number => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: byte(0), g: byte(2), b: byte(4), a: h.length === 8 ? byte(6) : 1 };
}

/** `#rrggbb`, or `#rrggbbaa` when not opaque. Channels are rounded to 8 bits. */
export function toHex(c: Rgba): string {
  const byte = (x: number): string =>
    Math.round(clamp01(x) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(c.r)}${byte(c.g)}${byte(c.b)}${c.a < 1 ? byte(c.a) : ''}`;
}

/** The same colour with a different alpha. */
export const withAlpha = (c: Rgba, a: number): Rgba => ({ ...c, a });

/** `fg` drawn over `bg` (source-over in gamma-encoded sRGB, as browsers composite). */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a + bg.a * (1 - fg.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (f: number, b: number): number => (f * fg.a + b * bg.a * (1 - fg.a)) / a;
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a };
}

/** WCAG 2.x relative luminance of an opaque colour. */
export function luminance(c: Rgba): number {
  return 0.2126 * decode(c.r) + 0.7152 * decode(c.g) + 0.0722 * decode(c.b);
}

/**
 * WCAG 2.x contrast ratio of `fg` over `bg`. Both are composited first: `bg` over white (the
 * page has an opaque root), then `fg` over that. Ratios are computed on 8-bit-rounded values,
 * what the screen actually shows.
 */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const round = (c: Rgba): Rgba => parseHex(toHex({ ...c, a: 1 }));
  const back = round(composite(bg, { r: 1, g: 1, b: 1, a: 1 }));
  const front = round(composite(fg, back));
  const l1 = luminance(front);
  const l2 = luminance(back);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
