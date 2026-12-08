import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { I18nProvider as AriaI18nProvider } from 'react-aria-components';
import { createTranslator, type Messages, type Translator } from './translator.js';

const I18nContext = createContext<Translator>(createTranslator('en-GB'));

export interface I18nProviderProps {
  /** BCP 47 locale for messages, dates and numbers (also handed to React Aria). */
  readonly locale: string;
  /** Message overrides on top of the English source. */
  readonly messages?: Messages | undefined;
  readonly children: ReactNode;
}

/** Provides `t()` and the locale to every kit component below it. */
export function I18nProvider({ locale, messages, children }: I18nProviderProps): ReactNode {
  const translator = useMemo(() => createTranslator(locale, messages), [locale, messages]);
  return (
    <I18nContext value={translator}>
      <AriaI18nProvider locale={locale}>{children}</AriaI18nProvider>
    </I18nContext>
  );
}

/** The active translator: `const { t, locale } = useI18n()`. */
export function useI18n(): Translator {
  return useContext(I18nContext);
}
