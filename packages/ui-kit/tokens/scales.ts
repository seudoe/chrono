/**
 * Non-colour tokens: density (decision G-Q12, prompt 03 §2.5), typography (§2.6), radius,
 * elevation, motion and stacking. All sizes are rem (1rem = 16px at 100% zoom), so Electron zoom
 * and OS text scaling work.
 */

export const DENSITIES = ['compact', 'comfortable'] as const;
export type Density = (typeof DENSITIES)[number];

/** px → rem string. */
export const rem = (px: number): string => `${String(px / 16)}rem`;

/**
 * Per-density sizes. Spacing steps 1–8: compact 2,4,6,8,12,16,24,32; comfortable
 * 4,8,12,16,24,32,48 (the prompt's scale), extended with 64 so both have eight steps.
 */
export const DENSITY: Readonly<Record<Density, Readonly<Record<string, string>>>> = {
  compact: {
    'space-1': rem(2),
    'space-2': rem(4),
    'space-3': rem(6),
    'space-4': rem(8),
    'space-5': rem(12),
    'space-6': rem(16),
    'space-7': rem(24),
    'space-8': rem(32),
    'font-size-ui': rem(13),
    'line-height-ui': rem(18),
    'row-height': rem(24),
    'control-height': rem(28),
    'icon-button-size': rem(28),
    'activity-item-size': rem(48),
    'status-bar-height': rem(22),
    'title-bar-height': rem(35),
    'hour-height': rem(48),
  },
  comfortable: {
    'space-1': rem(4),
    'space-2': rem(8),
    'space-3': rem(12),
    'space-4': rem(16),
    'space-5': rem(24),
    'space-6': rem(32),
    'space-7': rem(48),
    'space-8': rem(64),
    'font-size-ui': rem(14),
    'line-height-ui': rem(20),
    'row-height': rem(32),
    'control-height': rem(44),
    'icon-button-size': rem(44),
    'activity-item-size': rem(48),
    'status-bar-height': rem(26),
    'title-bar-height': rem(40),
    'hour-height': rem(60),
  },
};

/** Typography roles. `ui` follows density; the others are relative to it or fixed. */
export const TYPOGRAPHY: Readonly<Record<string, string>> = {
  'font-family':
    '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif',
  'font-family-mono':
    'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  'font-ui':
    'var(--font-weight-regular) var(--font-size-ui) / var(--line-height-ui) var(--font-family)',
  'font-ui-strong':
    'var(--font-weight-strong) var(--font-size-ui) / var(--line-height-ui) var(--font-family)',
  'font-label': `var(--font-weight-medium) var(--font-size-ui) / var(--line-height-ui) var(--font-family)`,
  'font-caption': `var(--font-weight-regular) ${rem(12)} / ${rem(16)} var(--font-family)`,
  'font-title': `var(--font-weight-strong) ${rem(14)} / ${rem(20)} var(--font-family)`,
  'font-section': `var(--font-weight-strong) ${rem(11)} / ${rem(16)} var(--font-family)`,
  'font-heading': `var(--font-weight-strong) ${rem(18)} / ${rem(24)} var(--font-family)`,
  'font-mono': `var(--font-weight-regular) var(--font-size-ui) / var(--line-height-ui) var(--font-family-mono)`,
  'font-weight-regular': '400',
  'font-weight-medium': '400',
  'font-weight-strong': '600',
};

export const SHAPE: Readonly<Record<string, string>> = {
  'radius-control': rem(4),
  'radius-panel': rem(6),
  'radius-overlay': rem(8),
  'radius-pill': '999px',
  'event-block-radius': rem(4),
  'border-width': '1px',
  'focus-width': '2px',
  'focus-offset': '1px',
};

export const MOTION: Readonly<Record<string, string>> = {
  'motion-fast': '100ms',
  'motion-medium': '140ms',
  'ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
};

/** Stacking order of overlay layers. */
export const LAYERS: Readonly<Record<string, string>> = {
  'z-sticky': '10',
  'z-drag': '50',
  'z-popover': '100',
  'z-modal': '200',
  'z-toast': '300',
  'z-trusted': '400',
};

/** Elevation shadows per theme (dark leans on surface steps, not shadow). */
export const ELEVATION: Readonly<Record<'light' | 'dark', Readonly<Record<string, string>>>> = {
  light: {
    'shadow-raised': '0 1px 2px rgb(16 24 40 / 0.1), 0 2px 8px rgb(16 24 40 / 0.06)',
    'shadow-overlay': '0 12px 32px rgb(16 24 40 / 0.18), 0 2px 8px rgb(16 24 40 / 0.1)',
    'shadow-inset-highlight': 'inset 0 1px 0 rgb(255 255 255 / 0.5)',
    'shadow-field': 'inset 0 1px 2px rgb(16 24 40 / 0.1)',
  },
  dark: {
    'shadow-raised': '0 1px 2px rgb(0 0 0 / 0.45), 0 3px 10px rgb(0 0 0 / 0.3)',
    'shadow-overlay': '0 14px 36px rgb(0 0 0 / 0.6), 0 2px 8px rgb(0 0 0 / 0.4)',
    'shadow-inset-highlight': 'inset 0 1px 0 rgb(255 255 255 / 0.07)',
    'shadow-field': 'inset 0 1px 3px rgb(0 0 0 / 0.5)',
  },
};
