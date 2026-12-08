import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  Text,
  UNSTABLE_Toast as AriaToast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as AriaToastQueue,
  UNSTABLE_ToastRegion as AriaToastRegion,
} from 'react-aria-components';
import { buttonStyles } from '../forms/Button.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import { TONE_ICON, type Tone } from './tone.js';
import styles from './feedback.module.css';

/** What a toast says. Keep the error copy elsewhere too: a toast is never the only record. */
export interface ToastContentData {
  readonly title: string;
  readonly description?: string | undefined;
  readonly tone?: Tone | undefined;
  /** One action, e.g. Undo. Pressing it also closes the toast. */
  readonly action?: { readonly label: string; readonly onAction: () => void } | undefined;
}

export type ToastQueue = AriaToastQueue<ToastContentData>;

/** A queue the app owns and pushes to (`queue.add(content, { timeout })`). */
export function createToastQueue(maxVisibleToasts = 3): ToastQueue {
  return new AriaToastQueue<ToastContentData>({ maxVisibleToasts });
}

/** Default auto-dismiss: long enough to read and press Undo (WCAG 2.2.1 allows pausing). */
export const TOAST_TIMEOUT_MS = 8000;

export interface ToastRegionProps {
  readonly queue: ToastQueue;
}

/**
 * The toast landmark (F6 reaches it). Toasts are announced politely, pause their timers while
 * hovered or focused, and close with their close button or Esc.
 */
export function ToastRegion({ queue }: ToastRegionProps): ReactNode {
  const { t } = useI18n();
  return (
    <AriaToastRegion queue={queue} className={styles.toastRegion} aria-label={t('toast.region')}>
      {({ toast }) => {
        const tone = toast.content.tone ?? 'info';
        return (
          <AriaToast toast={toast} className={styles.toast} data-tone={tone}>
            <span className={styles.toneIcon}>
              <Icon name={TONE_ICON[tone]} size="md" label={t(`tone.${tone}`)} />
            </span>
            <ToastContent className={styles.toastContent}>
              <Text slot="title" className={styles.toastTitle}>
                {toast.content.title}
              </Text>
              {toast.content.description !== undefined && (
                <Text slot="description" className={styles.toastDescription}>
                  {toast.content.description}
                </Text>
              )}
            </ToastContent>
            {toast.content.action && (
              <AriaButton
                className={`${buttonStyles.button} ${buttonStyles.secondary}`}
                onPress={() => {
                  toast.content.action?.onAction();
                  queue.close(toast.key);
                }}
              >
                {toast.content.action.label}
              </AriaButton>
            )}
            <AriaButton
              slot="close"
              aria-label={t('toast.dismiss')}
              className={`${buttonStyles.button} ${buttonStyles.ghost} ${buttonStyles.iconOnly}`}
            >
              <Icon name="x" size="sm" />
            </AriaButton>
          </AriaToast>
        );
      }}
    </AriaToastRegion>
  );
}
