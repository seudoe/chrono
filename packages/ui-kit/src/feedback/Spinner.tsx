import type { ReactNode } from 'react';
import { ProgressBar } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconSize } from '../icons/Icon.js';
import styles from './feedback.module.css';

export interface SpinnerProps {
  /** What is loading; defaults to "Loading". */
  readonly label?: string | undefined;
  readonly size?: IconSize | undefined;
  /** Decorative when something else already announces the busy state (e.g. a pending Button). */
  readonly decorative?: boolean | undefined;
}

/** Indeterminate progress (`role="progressbar"`) with an accessible label. */
export function Spinner({ label, size = 'md', decorative = false }: SpinnerProps): ReactNode {
  const { t } = useI18n();
  const glyph = <Icon name="loader" size={size} className={styles.spinnerGlyph} />;
  if (decorative) return <span className={styles.spinner}>{glyph}</span>;
  return (
    <ProgressBar
      isIndeterminate
      aria-label={label ?? t('feedback.loading')}
      className={styles.spinner}
    >
      {glyph}
    </ProgressBar>
  );
}
