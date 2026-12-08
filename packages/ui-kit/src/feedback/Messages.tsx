import type { ReactNode } from 'react';
import { Label, ProgressBar as AriaProgressBar } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { TONE_ICON, type Tone } from './tone.js';
import styles from './feedback.module.css';

export interface BannerProps {
  readonly tone: Tone;
  /** The condition, stated plainly: "You're offline. Changes are saved on this device." */
  readonly children: ReactNode;
  /** Actions such as "Retry now" or "Exit safe mode". */
  readonly actions?: ReactNode;
}

/**
 * A persistent condition (offline, sync paused, safe mode) across the top of a region. It is a
 * `status` region, so a banner that appears is announced politely; it stays until the condition
 * ends.
 */
export function Banner({ tone, children, actions }: BannerProps): ReactNode {
  const { t } = useI18n();
  return (
    <div role="status" className={styles.banner} data-tone={tone}>
      <span className={styles.toneIcon}>
        <Icon name={TONE_ICON[tone]} size="md" label={t(`tone.${tone}`)} />
      </span>
      <div className={styles.bannerText}>{children}</div>
      {actions !== undefined && <div className={styles.bannerActions}>{actions}</div>}
    </div>
  );
}

export interface InlineMessageProps {
  readonly tone: Tone;
  readonly children: ReactNode;
}

/** A message inside content, next to what it is about (e.g. "Moving here lets GitHub read this item"). */
export function InlineMessage({ tone, children }: InlineMessageProps): ReactNode {
  const { t } = useI18n();
  return (
    <div className={styles.inline} data-tone={tone}>
      <span className={styles.toneIcon}>
        <Icon name={TONE_ICON[tone]} size="sm" label={t(`tone.${tone}`)} />
      </span>
      <div>{children}</div>
    </div>
  );
}

export interface ProgressBarProps {
  readonly label: string;
  /** 0–`maxValue`; omit for indeterminate. */
  readonly value?: number | undefined;
  readonly maxValue?: number | undefined;
  /** Text after the bar instead of the percentage ("12 of 40 items"). */
  readonly valueLabel?: string | undefined;
}

/** Determinate or indeterminate progress with a visible label and value. */
export function ProgressBar({
  label,
  value,
  maxValue = 100,
  valueLabel,
}: ProgressBarProps): ReactNode {
  const indeterminate = value === undefined;
  return (
    <AriaProgressBar
      {...(indeterminate ? { isIndeterminate: true } : { value, maxValue })}
      {...(valueLabel !== undefined && { valueLabel })}
      className={styles.progress}
    >
      {({ percentage, valueText }) => (
        <>
          <Label className={styles.progressLabel}>{label}</Label>
          <span className={styles.progressValue}>{indeterminate ? null : valueText}</span>
          <div className={styles.progressTrack}>
            <div
              className={styles.progressFill}
              data-indeterminate={indeterminate || undefined}
              style={indeterminate ? undefined : { inlineSize: `${String(percentage ?? 0)}%` }}
            />
          </div>
        </>
      )}
    </AriaProgressBar>
  );
}

export interface SkeletonProps {
  /** Number of text lines to suggest. Only for layouts whose shape is predictable. */
  readonly lines?: number | undefined;
  /** Announced while loading ("Loading items"). */
  readonly label?: string | undefined;
}

/** Placeholder lines while a predictable layout loads (`aria-busy`, one announcement). */
export function Skeleton({ lines = 3, label }: SkeletonProps): ReactNode {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-busy
      aria-label={label ?? t('feedback.loading')}
      className={styles.skeleton}
    >
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className={styles.skeletonLine}
          style={{ inlineSize: i === lines - 1 && lines > 1 ? '60%' : '100%' }}
        />
      ))}
    </div>
  );
}

export interface EmptyStateProps {
  /** "No items on 5 December." Name the situation; no apology. */
  readonly title: string;
  readonly children?: ReactNode;
  /** A way forward: "Create item", "Clear filters". */
  readonly action?: ReactNode;
  readonly icon?: IconName | undefined;
}

/** "There is nothing here" (the data loaded fine). Visually and textually distinct from ErrorState. */
export function EmptyState({
  title,
  children,
  action,
  icon = 'calendar',
}: EmptyStateProps): ReactNode {
  return (
    <section className={styles.state} data-kind="empty" aria-label={title}>
      <span className={styles.stateIcon}>
        <Icon name={icon} size="xl" />
      </span>
      <h2 className={styles.stateTitle}>{title}</h2>
      {children !== undefined && <div className={styles.stateBody}>{children}</div>}
      {action}
    </section>
  );
}

export interface ErrorStateProps {
  /** "Couldn't load your calendar." Says it failed; never "No items". */
  readonly title: string;
  /** What the person can do and whether anything was lost. */
  readonly children?: ReactNode;
  /** Usually a "Try again" button. */
  readonly action?: ReactNode;
  /** A short technical reference (error code), never a stack trace. */
  readonly detail?: string | undefined;
}

/** "We couldn't load this" (UI-guide §20, §31): danger icon, its own wording, a retry. */
export function ErrorState({ title, children, action, detail }: ErrorStateProps): ReactNode {
  const { t } = useI18n();
  return (
    <section className={styles.state} data-kind="error" aria-label={title}>
      <span className={styles.stateIcon}>
        <Icon name="circle-alert" size="xl" label={t('tone.danger')} />
      </span>
      <h2 className={styles.stateTitle}>{title}</h2>
      {children !== undefined && <div className={styles.stateBody}>{children}</div>}
      {action}
      {detail !== undefined && <p className={styles.stateDetail}>{detail}</p>}
    </section>
  );
}
