import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { I18nProvider } from '../i18n/I18nProvider.js';
import type { Messages } from '../i18n/translator.js';
import type { Density, ThemeName } from '../tokens/tokens.generated.js';
import { getSystemTheme, subscribeSystemTheme } from './system-theme.js';

/** `system` follows the OS (the default); an explicit choice is persisted by the app (04). */
export type ThemePreference = 'system' | ThemeName;

export interface Appearance {
  readonly preference: ThemePreference;
  /** The theme actually shown. */
  readonly theme: ThemeName;
  readonly density: Density;
}

const AppearanceContext = createContext<Appearance>({
  preference: 'system',
  theme: 'light',
  density: 'compact',
});

export interface SynqroyProviderProps {
  readonly theme?: ThemePreference | undefined;
  readonly density?: Density | undefined;
  readonly locale?: string | undefined;
  readonly messages?: Messages | undefined;
  /**
   * The element that carries `data-theme` / `data-density`. Defaults to `<html>`, so overlays
   * portalled to `<body>` get the same tokens.
   */
  readonly root?: HTMLElement | undefined;
  readonly children: ReactNode;
}

/**
 * Root of every kit tree: theme, density, locale and messages. Applies `data-theme` (omitted for
 * `system`, so the stylesheet follows the OS) and `data-density` to the root element, restoring
 * the previous values on unmount.
 */
export function SynqroyProvider({
  theme = 'system',
  density = 'compact',
  locale = 'en-GB',
  messages,
  root,
  children,
}: SynqroyProviderProps): ReactNode {
  const system = useSyncExternalStore(subscribeSystemTheme, getSystemTheme, () => 'light' as const);

  useLayoutEffect(() => {
    const el = root ?? document.documentElement;
    const prevTheme = el.getAttribute('data-theme');
    const prevDensity = el.getAttribute('data-density');
    if (theme === 'system') el.removeAttribute('data-theme');
    else el.setAttribute('data-theme', theme);
    el.setAttribute('data-density', density);
    return () => {
      restore(el, 'data-theme', prevTheme);
      restore(el, 'data-density', prevDensity);
    };
  }, [root, theme, density]);

  const appearance = useMemo<Appearance>(
    () => ({ preference: theme, theme: theme === 'system' ? system : theme, density }),
    [theme, system, density],
  );

  return (
    <AppearanceContext value={appearance}>
      <I18nProvider locale={locale} messages={messages}>
        {children}
      </I18nProvider>
    </AppearanceContext>
  );
}

function restore(el: HTMLElement, name: string, value: string | null): void {
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/** The current theme preference, resolved theme and density. */
export function useAppearance(): Appearance {
  return useContext(AppearanceContext);
}
