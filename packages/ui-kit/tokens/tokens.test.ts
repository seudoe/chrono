import { describe, expect, it } from 'vitest';
import { composite, contrastRatio, oklch, parseHex, toHex } from './color.ts';
import { ITEM_COLOR_IDS, ITEM_COLORS } from './item-colors.ts';
import { MIN_RATIO, THEME_VARIANTS, colorValueHex, contrastPairs } from './pairs.ts';
import { PRIMITIVES } from './primitives.ts';
import { PUBLIC_TOKENS } from './public.ts';
import { DENSITY, SHAPE, TYPOGRAPHY } from './scales.ts';
import { COLOR_ROLES, FORCED_COLORS, THEMES } from './semantic.ts';

describe('colour math', () => {
  it('matches WCAG reference ratios', () => {
    expect(contrastRatio(parseHex('#000'), parseHex('#fff'))).toBeCloseTo(21, 5);
    expect(contrastRatio(parseHex('#fff'), parseHex('#fff'))).toBeCloseTo(1, 5);
    // #767676 is the classic lightest grey that passes 4.5:1 on white; #777 fails.
    expect(contrastRatio(parseHex('#767676'), parseHex('#ffffff'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseHex('#777777'), parseHex('#ffffff'))).toBeLessThan(4.5);
  });

  it('converts OKLCH to sRGB (CSS Color 4 reference points)', () => {
    expect(toHex(oklch(0.62796, 0.25768, 29.2339))).toBe('#ff0000');
    expect(toHex(oklch(1, 0, 0))).toBe('#ffffff');
    expect(toHex(oklch(0, 0, 0))).toBe('#000000');
  });

  it('maps out-of-gamut colours by reducing chroma only', () => {
    const c = oklch(0.9, 0.4, 262);
    expect(Math.max(c.r, c.g, c.b)).toBeLessThanOrEqual(1);
    expect(Math.min(c.r, c.g, c.b)).toBeGreaterThanOrEqual(0);
  });

  it('parses and prints hex, with alpha', () => {
    expect(parseHex('#abc')).toEqual(parseHex('#aabbcc'));
    expect(toHex(parseHex('#11223380'))).toBe('#11223380');
    expect(() => parseHex('red')).toThrow('Not a hex colour');
  });

  it('composites translucent layers (source-over)', () => {
    const half = composite(parseHex('#00000080'), parseHex('#ffffff'));
    expect(toHex(half)).toBe('#7f7f7f');
    expect(composite({ r: 0, g: 0, b: 0, a: 0 }, { r: 0, g: 0, b: 0, a: 0 }).a).toBe(0);
  });

  it('measures translucent text over its real background, not over white', () => {
    const dark = parseHex('#0e1114');
    expect(contrastRatio(parseHex('#ffffff80'), dark)).toBeLessThan(
      contrastRatio(parseHex('#ffffff'), dark),
    );
  });
});

describe('palette', () => {
  it.each(THEME_VARIANTS)('every rendered pair meets WCAG 2.2 AA in %s', (variant) => {
    const failures = contrastPairs(variant).flatMap((p) => {
      const [first, ...rest] = p.bg;
      const bg = rest.reduce((under, layer) => composite(layer, under), first ?? parseHex('#fff'));
      const ratio = contrastRatio(p.fg, bg);
      return ratio >= MIN_RATIO[p.kind] ? [] : [`${p.name}: ${ratio.toFixed(2)}`];
    });
    expect(failures).toEqual([]);
  });

  it('defines every role in both themes with a known primitive', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const role of COLOR_ROLES)
        expect(colorValueHex(THEMES[theme][role])).toMatch(/^#[0-9a-f]{6,8}$/);
    }
  });

  it('has 16 distinct item colours per theme', () => {
    expect(ITEM_COLOR_IDS).toHaveLength(16);
    for (const theme of ['light', 'dark'] as const) {
      expect(new Set(ITEM_COLOR_IDS.map((id) => ITEM_COLORS[theme][id].dot)).size).toBe(16);
    }
  });

  it('gives forced-colors a system colour for every essential role', () => {
    for (const role of ['text', 'control-border', 'focus', 'accent', 'selection-bg'] as const) {
      expect(FORCED_COLORS[role]).toMatch(/^[A-Z][A-Za-z]+$/);
    }
  });

  it('keeps primitive ramps ordered light to dark', () => {
    const lum = (hex: string): number => contrastRatio(parseHex(hex), parseHex('#000'));
    for (const family of ['neutral', 'blue', 'red', 'amber', 'green'] as const) {
      expect(lum(PRIMITIVES[`${family}.100`])).toBeGreaterThan(lum(PRIMITIVES[`${family}.500`]));
      expect(lum(PRIMITIVES[`${family}.500`])).toBeGreaterThan(lum(PRIMITIVES[`${family}.900`]));
    }
  });
});

describe('scales and public contract', () => {
  it('keeps every target ≥ 24 CSS px (WCAG 2.5.8) in both densities', () => {
    for (const d of ['compact', 'comfortable'] as const) {
      for (const k of ['row-height', 'control-height', 'icon-button-size'] as const) {
        expect(parseFloat(DENSITY[d][k] ?? '0') * 16).toBeGreaterThanOrEqual(24);
      }
    }
    expect(parseFloat(DENSITY.comfortable['control-height'] ?? '0') * 16).toBe(44);
  });

  it('defines the same keys in both densities', () => {
    expect(Object.keys(DENSITY.comfortable).sort()).toEqual(Object.keys(DENSITY.compact).sort());
  });

  it('maps every public token to an existing internal token, with unique names', () => {
    const names = PUBLIC_TOKENS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of PUBLIC_TOKENS) {
      if ('token' in t.source) {
        const k = t.source.token;
        expect(DENSITY.compact[k] ?? TYPOGRAPHY[k] ?? SHAPE[k]).toBeDefined();
      } else {
        expect(COLOR_ROLES).toContain(t.source.color);
      }
    }
  });
});
