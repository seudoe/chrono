import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { detectPlatform, KeyboardShortcut } from './KeyboardShortcut.js';

describe('KeyboardShortcut', () => {
  it('detects macOS from the user agent', () => {
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)' })).toBe(
      'mac',
    );
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(
      'other',
    );
    expect(detectPlatform(undefined)).toBe('other');
    vi.stubGlobal('navigator', undefined);
    expect(detectPlatform()).toBe('other');
  });

  it('names Alt and Meta per platform and translates modifier names', () => {
    render(
      <I18nProvider
        locale="de-DE"
        messages={{ 'key.ctrlShort': 'Strg', 'key.control': 'Steuerung' }}
      >
        <KeyboardShortcut keys="Mod+Alt+Meta+Enter" platform="other" />
        <KeyboardShortcut keys="Ctrl+Meta+Alt+X" platform="mac" />
      </I18nProvider>,
    );
    expect(screen.getByText('Steuerung Alt Windows Enter')).toBeTruthy();
    expect(screen.getByText('Strg')).toBeTruthy();
    expect(screen.getByText('↵')).toBeTruthy();
    expect(screen.getByText('Steuerung Command Option X')).toBeTruthy();
    expect(screen.getByText('⌃')).toBeTruthy();
  });
});
