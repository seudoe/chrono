/**
 * Message lookup (prompt 03 §10): every visible string is a key in en.json, formatted with ICU
 * MessageFormat (plurals, selects, numbers) for the active locale. No concatenated sentences.
 */
import { IntlMessageFormat, type PrimitiveType } from 'intl-messageformat';
import en from './en.json' with { type: 'json' };

export type MessageKey = keyof typeof en;
export type Messages = Readonly<Partial<Record<MessageKey, string>>>;
export type MessageValues = Readonly<Record<string, PrimitiveType>>;

/** English source messages; other locales are partial overrides that fall back to these. */
export const EN_MESSAGES: Readonly<Record<MessageKey, string>> = en;

export type Translate = (key: MessageKey, values?: MessageValues) => string;

export interface Translator {
  readonly locale: string;
  readonly t: Translate;
}

/**
 * A translator for `locale`. `overrides` replace individual messages (other locales, product
 * copy changes, tests); compiled formats are cached per translator.
 */
export function createTranslator(locale: string, overrides: Messages = {}): Translator {
  const cache = new Map<MessageKey, IntlMessageFormat>();
  const t: Translate = (key, values) => {
    let format = cache.get(key);
    if (!format) {
      const source = overrides[key] ?? EN_MESSAGES[key];
      format = new IntlMessageFormat(source, locale);
      cache.set(key, format);
    }
    const out = format.format(values);
    // Rich-text tags are not used by the kit, so the result is always a string.
    return typeof out === 'string' ? out : String(out);
  };
  return { locale, t };
}
