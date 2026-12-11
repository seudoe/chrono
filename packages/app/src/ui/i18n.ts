import { IntlMessageFormat } from 'intl-messageformat';
import en from './messages.en.json' with { type: 'json' };

export type AppMessageKey = keyof typeof en;
export type AppMessageValues = Readonly<Record<string, string | number>>;

const cache = new Map<string, IntlMessageFormat>();

/** App-level strings (the kit owns its own catalogue). Formats with the viewer's locale. */
export function t(key: AppMessageKey, values?: AppMessageValues): string {
  const locale = navigator.language;
  const id = `${locale}|${key}`;
  let format = cache.get(id);
  if (format === undefined) {
    format = new IntlMessageFormat(en[key], locale);
    cache.set(id, format);
  }
  return format.format<string>(values) as string;
}
