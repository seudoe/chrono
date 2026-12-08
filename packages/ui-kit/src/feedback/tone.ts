import type { IconName } from '../icons/Icon.js';

/** Feedback tones; each has its own icon shape, so tone is never colour alone. */
export type Tone = 'info' | 'success' | 'warning' | 'danger';

export const TONE_ICON: Readonly<Record<Tone, IconName>> = {
  info: 'info',
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'circle-alert',
};
