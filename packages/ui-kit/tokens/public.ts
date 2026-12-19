/**
 * The PUBLIC theme contract for extension views (decision H8, prompt 03 §9). The host injects
 * these `--synqroy-*` variables into extension iframes and pushes updates on theme or density
 * change.
 *
 * These names are a stable contract, versioned with the SDK (SemVer): renaming or removing one
 * is a breaking change. Internal tokens can change freely. Adding one is a minor change.
 */
import type { ColorRole } from './semantic.ts';

export interface PublicToken {
  /** Name without the `--synqroy-` prefix. */
  readonly name: string;
  /** The internal token it mirrors. */
  readonly source: { readonly color: ColorRole } | { readonly token: string };
  readonly description: string;
}

const color = (name: string, role: ColorRole, description: string): PublicToken => ({
  name,
  source: { color: role },
  description,
});
const token = (name: string, internal: string, description: string): PublicToken => ({
  name,
  source: { token: internal },
  description,
});

export const PUBLIC_TOKENS: readonly PublicToken[] = [
  color('canvas', 'canvas', 'Page background behind panels.'),
  color('surface', 'surface', 'Background of the view.'),
  color('surface-raised', 'surface-raised', 'Cards, popovers and menus above the surface.'),
  color('surface-sunken', 'surface-sunken', 'Inset areas such as wells and code blocks.'),
  color('text', 'text', 'Primary text.'),
  color('text-muted', 'text-muted', 'Secondary text. Still meets 4.5:1.'),
  color('text-disabled', 'text-disabled', 'Disabled text only (exempt from contrast).'),
  color('divider', 'divider-subtle', 'Decorative separators. Not for control boundaries.'),
  color('control-border', 'control-border', 'Boundaries of inputs and buttons (3:1).'),
  color('control-bg', 'control-bg', 'Background of inputs and secondary buttons.'),
  color('control-bg-hover', 'control-bg-hover', 'Hovered control background.'),
  color('field-bg', 'field-bg', 'Recessed background of text inputs, selects and date fields.'),
  color('field-bg-hover', 'field-bg-hover', 'Hovered text input background.'),
  color('accent', 'accent', 'Primary actions, links, checked controls.'),
  color('accent-hover', 'accent-hover', 'Hovered primary action.'),
  color('on-accent', 'on-accent', 'Text and icons on the accent colour.'),
  color('focus', 'focus', 'Focus ring colour.'),
  color('selection-bg', 'selection-bg', 'Selected row or item background.'),
  color('selection-text', 'selection-text', 'Text on the selection background.'),
  color('danger', 'danger', 'Errors and destructive actions (text and outlines).'),
  color('danger-bg', 'danger-bg', 'Background of error messages.'),
  color('warning', 'warning', 'Warnings (text and icons).'),
  color('warning-bg', 'warning-bg', 'Background of warning messages.'),
  color('success', 'success', 'Success (text and icons).'),
  color('success-bg', 'success-bg', 'Background of success messages.'),
  color('info', 'info', 'Information (text and icons).'),
  color('info-bg', 'info-bg', 'Background of information messages.'),
  token('font-family', 'font-family', 'UI font stack.'),
  token('font-family-mono', 'font-family-mono', 'Monospace font stack.'),
  token('font-size', 'font-size-ui', 'Base UI font size (follows density).'),
  token('line-height', 'line-height-ui', 'Base UI line height (follows density).'),
  token('space-1', 'space-1', 'Spacing step 1 (smallest; follows density).'),
  token('space-2', 'space-2', 'Spacing step 2.'),
  token('space-3', 'space-3', 'Spacing step 3.'),
  token('space-4', 'space-4', 'Spacing step 4.'),
  token('space-5', 'space-5', 'Spacing step 5.'),
  token('space-6', 'space-6', 'Spacing step 6.'),
  token('space-7', 'space-7', 'Spacing step 7.'),
  token('space-8', 'space-8', 'Spacing step 8 (largest).'),
  token('radius-control', 'radius-control', 'Corner radius of controls.'),
  token('radius-panel', 'radius-panel', 'Corner radius of panels and cards.'),
  token('control-height', 'control-height', 'Height of buttons and inputs (follows density).'),
  token('row-height', 'row-height', 'Height of list rows (follows density).'),
  token('focus-width', 'focus-width', 'Focus ring width.'),
];
