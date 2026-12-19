import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../i18n/I18nProvider.js';
import { SynqroyProvider, useAppearance } from './SynqroyProvider.js';
import { getSystemTheme, subscribeSystemTheme } from './system-theme.js';

function Probe() {
  const { preference, theme, density } = useAppearance();
  const { t } = useI18n();
  return <output>{`${preference}/${theme}/${density}/${t('count.items', { count: 2 })}`}</output>;
}

/** A controllable `prefers-color-scheme: dark` media query. */
function mockMatchMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches: initial,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  vi.stubGlobal('matchMedia', () => mql);
  return {
    set(dark: boolean) {
      mql.matches = dark;
      for (const l of listeners) l();
    },
    listeners,
  };
}

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-density');
});

describe('SynqroyProvider', () => {
  it('applies explicit theme and density to <html> and restores them on unmount', () => {
    document.documentElement.setAttribute('data-density', 'comfortable');
    const { unmount } = render(
      <SynqroyProvider theme="dark" density="compact">
        <Probe />
      </SynqroyProvider>,
    );
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(screen.getByRole('status').textContent).toBe('dark/dark/compact/2 items');
    unmount();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(document.documentElement.dataset.density).toBe('comfortable');
  });

  it('follows the system theme by omitting data-theme and tracking changes', () => {
    const media = mockMatchMedia(false);
    document.documentElement.setAttribute('data-theme', 'light');
    const { unmount } = render(
      <SynqroyProvider>
        <Probe />
      </SynqroyProvider>,
    );
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(screen.getByRole('status').textContent).toBe('system/light/compact/2 items');
    act(() => {
      media.set(true);
    });
    expect(screen.getByRole('status').textContent).toBe('system/dark/compact/2 items');
    unmount();
    expect(media.listeners.size).toBe(0);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('can target another root element and pass locale and messages', () => {
    const root = document.createElement('div');
    render(
      <SynqroyProvider
        theme="light"
        density="comfortable"
        root={root}
        locale="de-DE"
        messages={{ 'count.items': 'n={count}' }}
      >
        <Probe />
      </SynqroyProvider>,
    );
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.density).toBe('comfortable');
    expect(screen.getByRole('status').textContent).toBe('light/light/comfortable/n=2');
  });

  it('has light defaults outside any provider', () => {
    render(<Probe />);
    expect(screen.getByRole('status').textContent).toBe('system/light/compact/2 items');
  });
});

describe('system theme store', () => {
  it('reads light where matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(getSystemTheme()).toBe('light');
    const unsubscribe = subscribeSystemTheme(() => undefined);
    expect(() => {
      unsubscribe();
    }).not.toThrow();
  });
});
