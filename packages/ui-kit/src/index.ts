/**
 * @chrono/ui-kit: the design system every Chrono screen is built from (prompt 03).
 * Importing the package loads the global stylesheet (tokens + base layer); the built package also
 * ships it, with every component's styles, as `@chrono/ui-kit/styles.css`.
 */
import './styles/index.css';

export { I18nProvider, useI18n, type I18nProviderProps } from './i18n/I18nProvider.js';
export {
  createTranslator,
  EN_MESSAGES,
  type MessageKey,
  type Messages,
  type MessageValues,
  type Translate,
  type Translator,
} from './i18n/translator.js';
export {
  ChronoProvider,
  useAppearance,
  type Appearance,
  type ChronoProviderProps,
  type ThemePreference,
} from './theme/ChronoProvider.js';
export { getSystemTheme, subscribeSystemTheme } from './theme/system-theme.js';
export {
  COLOR_ROLES,
  DENSITIES,
  ITEM_COLOR_HEX,
  ITEM_COLOR_IDS,
  PUBLIC_TOKEN_NAMES,
  THEME_COLORS,
  THEME_NAMES,
  type ColorRole,
  type Density,
  type ItemColorId,
  type ThemeName,
} from './tokens/tokens.generated.js';
