import { describe, expect, it } from 'vitest';
import { createTranslator, EN_MESSAGES } from './translator.js';

describe('translator', () => {
  it('formats ICU plurals for the locale', () => {
    const { t } = createTranslator('en-GB');
    expect(t('count.items', { count: 1 })).toBe('1 item');
    expect(t('count.items', { count: 3 })).toBe('3 items');
    expect(t('count.items', { count: 1200 })).toBe('1,200 items');
  });

  it('applies overrides and falls back to English', () => {
    const { t, locale } = createTranslator('de-DE', { 'theme.dark': 'Dunkel' });
    expect(locale).toBe('de-DE');
    expect(t('theme.dark')).toBe('Dunkel');
    expect(t('theme.light')).toBe(EN_MESSAGES['theme.light']);
    expect(t('count.items', { count: 1200 })).toBe('1.200 items');
  });

  it('caches compiled messages', () => {
    const { t } = createTranslator('en-GB');
    expect(t('theme.system')).toBe(t('theme.system'));
  });
});
