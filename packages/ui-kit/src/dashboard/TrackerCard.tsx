import type { Status } from '@kalends/core';
import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { ProgressBar } from '../feedback/Messages.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import styles from './dashboard.module.css';
import { nextTrackerItem, type TrackerLinkedItem, trackerProgress } from './model.js';

export interface TrackerCardProps {
  readonly title: string;
  readonly status: Status;
  /** Linked items in time order. */
  readonly items: readonly TrackerLinkedItem[];
  /** When set, the tracker is stale: "No updates since {since}". Already formatted. */
  readonly staleSince?: string | undefined;
  readonly onOpenItem?: ((id: string) => void) | undefined;
}

/**
 * A tracker at a glance (prompt 03 §5.3): title, status pill, progress as "n of m", the next
 * open linked item, a stale warning, and the linked items as a vertical timeline.
 */
export function TrackerCard({
  title,
  status,
  items,
  staleSince,
  onOpenItem,
}: TrackerCardProps): ReactNode {
  const { t } = useI18n();
  const { done, total } = trackerProgress(items);
  const next = nextTrackerItem(items);
  return (
    <article className={styles.card} aria-label={title}>
      <header className={styles.cardHeader}>
        <Icon name="type-tracker" size="sm" />
        <h3 className={styles.cardTitle}>{title}</h3>
        <span className={styles.pill} data-status={status}>
          {t(`status.${status}`)}
        </span>
      </header>
      <ProgressBar
        label={t('dashboard.tracker.progress')}
        value={done}
        maxValue={Math.max(total, 1)}
        valueLabel={t('dashboard.tracker.of', { done, total })}
      />
      {staleSince !== undefined && (
        <p className={styles.stale} role="note">
          <Icon name="triangle-alert" size="xs" />
          {t('dashboard.tracker.stale', { since: staleSince })}
        </p>
      )}
      <p className={styles.next}>
        {next === undefined
          ? t('dashboard.tracker.allDone')
          : t('dashboard.tracker.next', { title: next.title })}
      </p>
      {items.length > 0 && (
        <ol className={styles.timeline} aria-label={t('dashboard.tracker.linked')}>
          {items.map((item) => (
            <li
              key={item.id}
              className={styles.step}
              data-status={item.status}
              aria-current={item === next ? 'step' : undefined}
            >
              <span className={styles.dot} aria-hidden />
              <div className={styles.stepBody}>
                {onOpenItem === undefined ? (
                  <span className={styles.stepTitle}>{item.title}</span>
                ) : (
                  <Button
                    className={styles.stepLink}
                    onPress={() => {
                      onOpenItem(item.id);
                    }}
                  >
                    {item.title}
                  </Button>
                )}
                <span className={styles.stepMeta}>
                  {t(`status.${item.status}`)}
                  {item.when !== undefined && t('dashboard.tracker.meta', { value: item.when })}
                  {item.role !== undefined && t('dashboard.tracker.meta', { value: item.role })}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
