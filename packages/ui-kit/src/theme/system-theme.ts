/**
 * The operating system's colour scheme, as a subscribable store (for useSyncExternalStore).
 */
import type { ThemeName } from '../tokens/tokens.generated.js';

const QUERY = '(prefers-color-scheme: dark)';

function media(): MediaQueryList | undefined {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? undefined
    : window.matchMedia(QUERY);
}

/** Current system theme; `light` where it can't be read (server, tests without matchMedia). */
export function getSystemTheme(): ThemeName {
  return media()?.matches ? 'dark' : 'light';
}

/** Calls `onChange` whenever the system theme changes; returns the unsubscribe function. */
export function subscribeSystemTheme(onChange: () => void): () => void {
  const m = media();
  if (!m) return () => undefined;
  m.addEventListener('change', onChange);
  return () => {
    m.removeEventListener('change', onChange);
  };
}
