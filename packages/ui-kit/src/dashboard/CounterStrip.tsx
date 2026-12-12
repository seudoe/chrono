import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import styles from './dashboard.module.css';
import { COUNTER_KINDS, type CounterKind, type Counters } from './model.js';

const ICON: Readonly<Record<CounterKind, IconName>> = {
  now: 'clock',
  active: 'list-checks',
  upcoming: 'calendar-days',
  overdue: 'circle-alert',
  today: 'calendar',
};

export interface CounterStripProps {
  readonly counters: Counters;
  /** Opens the matching filtered list. */
  readonly onSelect: (kind: CounterKind) => void;
  /** Icon and number only (status bar). The full label stays the accessible name. */
  readonly condensed?: boolean | undefined;
  /** One full-width row per counter, for a narrow column. */
  readonly stacked?: boolean | undefined;
}

/**
 * The five dashboard counters (prompt 03 §5.3): happening now, active commitments, upcoming
 * deadlines, overdue and today. Each is a button named in full ("3 items happening now").
 */
export function CounterStrip({
  counters,
  onSelect,
  condensed = false,
  stacked = false,
}: CounterStripProps): ReactNode {
  const { t } = useI18n();
  return (
    <ul
      className={styles.counters}
      data-condensed={condensed || undefined}
      data-stacked={stacked || undefined}
      aria-label={t('dashboard.counters.label')}
    >
      {COUNTER_KINDS.map((kind) => {
        const count = counters[kind];
        const name = t(`dashboard.counter.${kind}`, { count });
        return (
          <li key={kind}>
            <Button
              className={styles.counter}
              data-kind={kind}
              data-alert={(kind === 'overdue' && count > 0) || undefined}
              aria-label={name}
              onPress={() => {
                onSelect(kind);
              }}
            >
              <Icon name={ICON[kind]} size="sm" />
              <span className={styles.count} aria-hidden>
                {count}
              </span>
              {!condensed && ' '}
              {!condensed && (
                <span className={styles.counterLabel} aria-hidden>
                  {t(`dashboard.counter.short.${kind}`, { count })}
                </span>
              )}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
