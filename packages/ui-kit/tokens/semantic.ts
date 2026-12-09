/**
 * Semantic layer (UI-guide §9, §28): colours chosen for a purpose. Components use only these
 * (as `var(--role)`). Light and dark are designed separately; dark is not an inversion.
 *
 * Every foreground/background pair that is actually rendered is listed in pairs.ts and measured
 * by scripts/check-contrast.ts against WCAG 2.2 AA.
 */
import type { PrimitiveName } from './primitives.ts';

/** A primitive, optionally with alpha (translucent tints are composited before measuring). */
export type ColorValue = PrimitiveName | { readonly ref: PrimitiveName; readonly alpha: number };

const a = (ref: PrimitiveName, alpha: number): ColorValue => ({ ref, alpha });

export const COLOR_ROLES = [
  // surfaces
  'canvas',
  'surface',
  'surface-sunken',
  'surface-raised',
  'surface-overlay',
  'surface-hover',
  'scrim',
  // text
  'text',
  'text-muted',
  'text-disabled',
  // boundaries and controls
  'divider-subtle',
  'control-border',
  'control-bg',
  'control-bg-hover',
  'control-bg-pressed',
  // text inputs: recessed wells, so a field reads as a hollow, not a button
  'field-bg',
  'field-bg-hover',
  // accent, focus, selection
  'accent',
  'accent-hover',
  'on-accent',
  'accent-2',
  'accent-2-deep',
  'focus',
  'selection-bg',
  'selection-bg-inactive',
  'selection-text',
  // feedback
  'danger',
  'danger-bg',
  'on-danger',
  'warning',
  'warning-bg',
  'success',
  'success-bg',
  'info',
  'info-bg',
  // calendar
  'today-marker',
  'on-today-marker',
  'now-line',
  'weekend-tint',
  'non-working-tint',
  'drop-target',
  'drop-target-border',
  'drag-preview',
  // window chrome (VS Code-style regions, each its own role)
  'title-bar-bg',
  'title-bar-text',
  'activity-bar-bg',
  'activity-bar-fg',
  'activity-bar-fg-active',
  'activity-bar-indicator',
  'sidebar-bg',
  'status-bar-bg',
  'status-bar-text',
  'status-bar-hover',
] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

export const THEME_NAMES = ['light', 'dark'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export const THEMES: Readonly<Record<ThemeName, Readonly<Record<ColorRole, ColorValue>>>> = {
  light: {
    canvas: 'neutral.100',
    surface: 'white',
    'surface-sunken': 'neutral.150',
    'surface-raised': 'white',
    'surface-overlay': 'white',
    'surface-hover': a('neutral.900', 0.06),
    scrim: a('neutral.990', 0.4),

    text: 'neutral.950',
    'text-muted': 'neutral.700',
    'text-disabled': 'neutral.500',

    'divider-subtle': a('neutral.900', 0.09),
    'control-border': 'neutral.600',
    'control-bg': 'neutral.100',
    'control-bg-hover': 'neutral.150',
    'control-bg-pressed': 'neutral.200',
    'field-bg': 'white',
    'field-bg-hover': 'neutral.50',

    accent: 'blue.700',
    'accent-hover': 'blue.800',
    'on-accent': 'white',
    'accent-2': 'violet.700',
    'accent-2-deep': 'violet.700',
    focus: 'blue.700',
    'selection-bg': 'blue.100',
    'selection-bg-inactive': 'neutral.150',
    'selection-text': 'neutral.950',

    danger: 'red.700',
    'danger-bg': 'red.50',
    'on-danger': 'white',
    warning: 'amber.800',
    'warning-bg': 'amber.50',
    success: 'green.800',
    'success-bg': 'green.50',
    info: 'blue.700',
    'info-bg': 'blue.50',

    'today-marker': 'blue.700',
    'on-today-marker': 'white',
    'now-line': 'red.600',
    'weekend-tint': a('neutral.900', 0.03),
    'non-working-tint': a('neutral.900', 0.05),
    'drop-target': a('blue.600', 0.12),
    'drop-target-border': 'blue.700',
    'drag-preview': a('blue.700', 0.18),

    'title-bar-bg': 'neutral.150',
    'title-bar-text': 'neutral.900',
    'activity-bar-bg': 'neutral.150',
    'activity-bar-fg': 'neutral.700',
    'activity-bar-fg-active': 'neutral.990',
    'activity-bar-indicator': 'blue.700',
    'sidebar-bg': 'neutral.50',
    'status-bar-bg': 'blue.700',
    'status-bar-text': 'white',
    'status-bar-hover': 'blue.800',
  },
  dark: {
    canvas: 'gray.990',
    surface: 'gray.900',
    'surface-sunken': 'gray.975',
    'surface-raised': 'gray.850',
    'surface-overlay': 'gray.800',
    'surface-hover': a('neutral.50', 0.07),
    scrim: a('black', 0.6),

    text: 'neutral.50',
    'text-muted': 'neutral.300',
    'text-disabled': 'neutral.500',

    'divider-subtle': a('neutral.50', 0.09),
    'control-border': 'neutral.400',
    'control-bg': 'gray.850',
    'control-bg-hover': 'gray.800',
    'control-bg-pressed': 'gray.900',
    'field-bg': 'gray.975',
    'field-bg-hover': 'gray.960',

    accent: 'blue.300',
    'accent-hover': 'blue.200',
    'on-accent': 'neutral.990',
    'accent-2': 'violet.300',
    'accent-2-deep': 'violet.800',
    focus: 'blue.300',
    'selection-bg': 'blue.900',
    'selection-bg-inactive': 'gray.800',
    'selection-text': 'neutral.50',

    danger: 'red.300',
    'danger-bg': 'red.950',
    'on-danger': 'neutral.990',
    warning: 'amber.300',
    'warning-bg': 'amber.950',
    success: 'green.300',
    'success-bg': 'green.950',
    info: 'blue.300',
    'info-bg': 'blue.950',

    'today-marker': 'blue.300',
    'on-today-marker': 'neutral.990',
    'now-line': 'red.400',
    'weekend-tint': a('neutral.50', 0.025),
    'non-working-tint': a('black', 0.18),
    'drop-target': a('blue.400', 0.16),
    'drop-target-border': 'blue.300',
    'drag-preview': a('blue.300', 0.2),

    'title-bar-bg': 'gray.990',
    'title-bar-text': 'neutral.100',
    'activity-bar-bg': 'gray.990',
    'activity-bar-fg': 'neutral.400',
    'activity-bar-fg-active': 'neutral.50',
    'activity-bar-indicator': 'blue.300',
    'sidebar-bg': 'gray.950',
    'status-bar-bg': 'blue.800',
    'status-bar-text': 'white',
    'status-bar-hover': 'blue.700',
  },
};

/**
 * Windows High Contrast / `forced-colors: active` (P1 behaviour, prompt 03 §2.4): roles map to
 * CSS system colours so the user's palette wins and boundaries stay visible.
 */
export const FORCED_COLORS: Readonly<Partial<Record<ColorRole, string>>> = {
  canvas: 'Canvas',
  surface: 'Canvas',
  'surface-sunken': 'Canvas',
  'surface-raised': 'Canvas',
  'surface-overlay': 'Canvas',
  'surface-hover': 'Canvas',
  text: 'CanvasText',
  'text-muted': 'CanvasText',
  'text-disabled': 'GrayText',
  'divider-subtle': 'CanvasText',
  'control-border': 'ButtonText',
  'control-bg': 'ButtonFace',
  'control-bg-hover': 'ButtonFace',
  'control-bg-pressed': 'ButtonFace',
  'field-bg': 'Field',
  'field-bg-hover': 'Field',
  accent: 'Highlight',
  'accent-hover': 'Highlight',
  'on-accent': 'HighlightText',
  'accent-2': 'Highlight',
  'accent-2-deep': 'Highlight',
  focus: 'Highlight',
  'selection-bg': 'Highlight',
  'selection-bg-inactive': 'Highlight',
  'selection-text': 'HighlightText',
  danger: 'CanvasText',
  warning: 'CanvasText',
  success: 'CanvasText',
  info: 'CanvasText',
  'today-marker': 'Highlight',
  'on-today-marker': 'HighlightText',
  'now-line': 'Highlight',
  'drop-target-border': 'Highlight',
  'title-bar-bg': 'Canvas',
  'title-bar-text': 'CanvasText',
  'activity-bar-bg': 'Canvas',
  'activity-bar-fg': 'CanvasText',
  'activity-bar-fg-active': 'CanvasText',
  'activity-bar-indicator': 'Highlight',
  'sidebar-bg': 'Canvas',
  'status-bar-bg': 'Canvas',
  'status-bar-text': 'CanvasText',
  'status-bar-hover': 'Canvas',
};

/**
 * `prefers-contrast: more`: essential boundaries and secondary text get stronger, per theme.
 */
export const MORE_CONTRAST: Readonly<Record<ThemeName, Partial<Record<ColorRole, ColorValue>>>> = {
  light: {
    'text-muted': 'neutral.900',
    'divider-subtle': 'neutral.600',
    'control-border': 'neutral.900',
  },
  dark: {
    'text-muted': 'neutral.100',
    'divider-subtle': 'neutral.400',
    'control-border': 'neutral.200',
  },
};
