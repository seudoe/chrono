/**
 * Every foreground/background pair the kit renders, with the WCAG 2.2 AA threshold it must meet
 * (prompt 03 §2.4, UI-guide §10):
 *
 * - `text`  4.5:1: ordinary text, including secondary text, placeholders and status text
 * - `large` 3:1:   text ≥ 24px, or ≥ 18.67px bold
 * - `ui`    3:1:   boundaries and graphics needed to identify a control, a state or an object
 *                  (SC 1.4.11): control borders, focus rings, markers, item borders and dots
 *
 * A background is a stack, bottom first: translucent layers (tints, hover, hatch) are composited
 * over the real surface before measuring. Disabled text is exempt (WCAG "inactive components")
 * and is not listed. Components that add a pair add it here, or the contrast check misses it.
 */
import { type Rgba, parseHex, withAlpha } from './color.ts';
import { ITEM_COLOR_IDS, ITEM_COLORS } from './item-colors.ts';
import { PRIMITIVES } from './primitives.ts';
import {
  type ColorRole,
  type ColorValue,
  MORE_CONTRAST,
  THEMES,
  type ThemeName,
} from './semantic.ts';

export type PairKind = 'text' | 'large' | 'ui';
export const MIN_RATIO: Readonly<Record<PairKind, number>> = { text: 4.5, large: 3, ui: 3 };

export interface ContrastPair {
  readonly name: string;
  readonly kind: PairKind;
  readonly fg: Rgba;
  /** Bottom first. */
  readonly bg: readonly Rgba[];
}

export type ThemeVariant = ThemeName | `${ThemeName}-more-contrast`;
export const THEME_VARIANTS: readonly ThemeVariant[] = [
  'light',
  'dark',
  'light-more-contrast',
  'dark-more-contrast',
];

/** A colour value as hex (`#rrggbb` or `#rrggbbaa`). */
export function colorValueHex(v: ColorValue): string {
  if (typeof v === 'string') return PRIMITIVES[v];
  return (
    PRIMITIVES[v.ref] +
    Math.round(v.alpha * 255)
      .toString(16)
      .padStart(2, '0')
  );
}

/** The resolved role map of a theme variant. */
export function roleValues(variant: ThemeVariant): Readonly<Record<ColorRole, ColorValue>> {
  const theme: ThemeName = variant.startsWith('dark') ? 'dark' : 'light';
  return variant.endsWith('more-contrast')
    ? { ...THEMES[theme], ...MORE_CONTRAST[theme] }
    : THEMES[theme];
}

const TEXT_SURFACES: readonly (ColorRole | readonly ColorRole[])[] = [
  'canvas',
  'surface',
  'surface-sunken',
  'surface-raised',
  'surface-overlay',
  'sidebar-bg',
  'control-bg',
  'control-bg-hover',
  'control-bg-pressed',
  'field-bg',
  'field-bg-hover',
  'selection-bg-inactive',
  ['surface', 'surface-hover'],
  ['sidebar-bg', 'surface-hover'],
  ['surface-raised', 'surface-hover'],
  ['surface', 'weekend-tint'],
  ['surface', 'non-working-tint'],
  ['surface', 'non-working-tint', 'weekend-tint'],
  ['surface', 'drop-target'],
];

const BOUNDARY_SURFACES: readonly ColorRole[] = [
  'canvas',
  'surface',
  'surface-sunken',
  'surface-raised',
  'surface-overlay',
  'sidebar-bg',
  'control-bg',
  'field-bg',
];

/** All pairs of one theme variant. */
export function contrastPairs(variant: ThemeVariant): ContrastPair[] {
  const theme: ThemeName = variant.startsWith('dark') ? 'dark' : 'light';
  const roles = roleValues(variant);
  const c = (r: ColorRole): Rgba => parseHex(colorValueHex(roles[r]));
  const stack = (s: ColorRole | readonly ColorRole[]): Rgba[] =>
    typeof s === 'string' ? [c(s)] : s.map(c);
  const label = (s: ColorRole | readonly ColorRole[]): string =>
    typeof s === 'string' ? s : s.join('+');
  const out: ContrastPair[] = [];
  const add = (name: string, kind: PairKind, fg: Rgba, bg: Rgba[]): void => {
    out.push({ name, kind, fg, bg });
  };

  // Text and secondary text on every surface they appear on.
  for (const s of TEXT_SURFACES) {
    add(`text on ${label(s)}`, 'text', c('text'), stack(s));
    add(`text-muted on ${label(s)}`, 'text', c('text-muted'), stack(s));
  }
  for (const s of [
    'canvas',
    'surface',
    'surface-raised',
    'surface-overlay',
    'sidebar-bg',
    'control-bg',
  ] as const) {
    add(`accent (link text) on ${s}`, 'text', c('accent'), stack(s));
    for (const f of ['danger', 'warning', 'success', 'info'] as const)
      add(`${f} text on ${s}`, 'text', c(f), stack(s));
  }
  for (const f of ['danger', 'warning', 'success', 'info'] as const) {
    add(`${f} text on ${f}-bg`, 'text', c(f), stack(`${f}-bg`));
    add(`text on ${f}-bg`, 'text', c('text'), stack(`${f}-bg`));
  }
  for (const s of ['selection-bg', 'selection-bg-inactive'] as const) {
    add(`selection-text on ${s}`, 'text', c('selection-text'), stack(s));
    add(`text-muted on ${s}`, 'text', c('text-muted'), stack(s));
  }
  add('on-accent on accent', 'text', c('on-accent'), stack('accent'));
  add('on-accent on accent-hover', 'text', c('on-accent'), stack('accent-hover'));
  add('on-accent on accent-2', 'text', c('on-accent'), stack('accent-2'));
  add('status-bar-text on accent-2-deep', 'text', c('status-bar-text'), stack('accent-2-deep'));
  add('on-danger on danger', 'text', c('on-danger'), stack('danger'));
  add('on-today-marker on today-marker', 'text', c('on-today-marker'), stack('today-marker'));
  add('title-bar-text on title-bar-bg', 'text', c('title-bar-text'), stack('title-bar-bg'));
  add('status-bar-text on status-bar-bg', 'text', c('status-bar-text'), stack('status-bar-bg'));
  add(
    'status-bar-text on status-bar-hover',
    'text',
    c('status-bar-text'),
    stack('status-bar-hover'),
  );

  // Boundaries, focus and markers (3:1 against what they touch).
  for (const s of BOUNDARY_SURFACES) {
    add(`control-border vs ${s}`, 'ui', c('control-border'), stack(s));
    add(`focus vs ${s}`, 'ui', c('focus'), stack(s));
    add(`accent (checked control) vs ${s}`, 'ui', c('accent'), stack(s));
    add(`accent-2 (graphic) vs ${s}`, 'ui', c('accent-2'), stack(s));
    add(`danger (error outline) vs ${s}`, 'ui', c('danger'), stack(s));
  }
  add('focus vs selection-bg', 'ui', c('focus'), stack('selection-bg'));
  add('focus vs title-bar-bg', 'ui', c('focus'), stack('title-bar-bg'));
  add('focus vs activity-bar-bg', 'ui', c('focus'), stack('activity-bar-bg'));
  add('activity-bar-fg vs activity-bar-bg', 'ui', c('activity-bar-fg'), stack('activity-bar-bg'));
  add(
    'activity-bar-fg-active vs activity-bar-bg',
    'ui',
    c('activity-bar-fg-active'),
    stack('activity-bar-bg'),
  );
  add(
    'activity-bar-indicator vs activity-bar-bg',
    'ui',
    c('activity-bar-indicator'),
    stack('activity-bar-bg'),
  );
  add('today-marker vs surface', 'ui', c('today-marker'), stack('surface'));
  add('today-marker vs sidebar-bg', 'ui', c('today-marker'), stack('sidebar-bg'));
  add('now-line vs surface', 'ui', c('now-line'), stack('surface'));
  add(
    'now-line vs surface+non-working-tint',
    'ui',
    c('now-line'),
    stack(['surface', 'non-working-tint']),
  );
  add('drop-target-border vs surface', 'ui', c('drop-target-border'), stack('surface'));
  add('drop-target-border vs sidebar-bg', 'ui', c('drop-target-border'), stack('sidebar-bg'));

  // Item colours: text on fill (also under the tentative hatch), border and dot on surfaces.
  for (const id of ITEM_COLOR_IDS) {
    const ic = ITEM_COLORS[theme][id];
    const fill = parseHex(ic.fill);
    const border = parseHex(ic.border);
    add(`item ${id}: text on fill`, 'text', parseHex(ic.text), [fill]);
    add(`item ${id}: text on fill+hatch`, 'text', parseHex(ic.text), [
      fill,
      withAlpha(border, 0.18),
    ]);
    add(`item ${id}: text on selected fill`, 'text', parseHex(ic.text), [fill, c('surface-hover')]);
    for (const s of ['canvas', 'surface', 'surface-raised', 'sidebar-bg'] as const) {
      add(`item ${id}: border vs ${s}`, 'ui', border, stack(s));
      add(`item ${id}: dot vs ${s}`, 'ui', parseHex(ic.dot), stack(s));
    }
    add(
      `item ${id}: border vs surface+non-working-tint`,
      'ui',
      border,
      stack(['surface', 'non-working-tint']),
    );
  }
  return out;
}
