/**
 * Window zoom with Ctrl and + / - / 0 (Cmd on a Mac), as in VS Code. Electron has no such keys
 * unless a menu provides them, and this app has no menu on Windows and Linux.
 */
export type ZoomAction = 'in' | 'out' | 'reset';

export const ZOOM_SETTING = 'window.zoom';
const STEP = 0.5;
const MIN = -3;
const MAX = 5;

interface Keys {
  readonly type: string;
  readonly key: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
}

/** What a key press asks for, if anything. Shift is allowed: "+" is Shift and "=" on most keyboards. */
export function zoomShortcut(input: Keys, mac: boolean): ZoomAction | undefined {
  if (input.type !== 'keyDown' || input.alt) return undefined;
  if (mac ? !input.meta || input.control : !input.control || input.meta) return undefined;
  if (input.key === '=' || input.key === '+') return 'in';
  if (input.key === '-' || input.key === '_') return 'out';
  if (input.key === '0') return 'reset';
  return undefined;
}

export function nextZoom(level: number, action: ZoomAction): number {
  if (action === 'reset') return 0;
  const next = level + (action === 'in' ? STEP : -STEP);
  return Math.min(MAX, Math.max(MIN, next));
}

/** A saved level, or none if it is not a usable number. */
export function savedZoom(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX, Math.max(MIN, value))
    : 0;
}
