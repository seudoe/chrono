import type { ReactNode } from 'react';
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { Button, IconButton } from '../forms/Button.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import styles from './overlays.module.css';

export interface DialogProps {
  readonly title: string;
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: ReactNode;
  /** Footer actions (buttons), in reading order; the primary action goes last. */
  readonly actions?: ReactNode;
  /** Close on a click outside (off for forms, so typed input is never lost). */
  readonly isDismissable?: boolean | undefined;
  readonly width?: 'small' | 'medium' | 'large' | undefined;
}

const WIDTH = { small: '24rem', medium: '32rem', large: '48rem' } as const;

/**
 * Modal dialog: traps focus, Esc closes, focus returns to the element that opened it
 * (UI-guide §16). Controlled; the app decides when it opens.
 */
export function Dialog({
  title,
  isOpen,
  onOpenChange,
  children,
  actions,
  isDismissable = false,
  width = 'medium',
}: DialogProps): ReactNode {
  const { t } = useI18n();
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
      className={styles.overlay}
    >
      <Modal className={styles.modal} style={{ ['--dialog-width' as string]: WIDTH[width] }}>
        <AriaDialog className={styles.dialog}>
          {({ close }) => (
            <>
              <header className={styles.header}>
                <Heading slot="title" className={styles.title}>
                  {title}
                </Heading>
                <IconButton icon="x" label={t('dialog.close')} onPress={close} hideTooltip />
              </header>
              <div className={styles.body}>{children}</div>
              {actions !== undefined && <footer className={styles.footer}>{actions}</footer>}
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

export interface AlertDialogProps {
  /** Names the object: "Delete 'Semester 5'?" */
  readonly title: string;
  /** States the consequence: "Its 42 items will be deleted too." */
  readonly children: ReactNode;
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Names the action: "Delete directory". */
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly cancelLabel?: string | undefined;
  readonly tone?: 'danger' | 'warning' | undefined;
  readonly isPending?: boolean | undefined;
}

/**
 * Confirmation (`role="alertdialog"`). Focus starts on Cancel, so Enter never destroys by
 * accident; the confirm button names the action.
 */
export function AlertDialog({
  title,
  children,
  isOpen,
  onOpenChange,
  confirmLabel,
  onConfirm,
  cancelLabel,
  tone = 'danger',
  isPending = false,
}: AlertDialogProps): ReactNode {
  const { t } = useI18n();
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={onOpenChange} className={styles.overlay}>
      <Modal className={styles.modal} style={{ ['--dialog-width' as string]: WIDTH.small }}>
        <AriaDialog role="alertdialog" className={styles.dialog}>
          {({ close }) => (
            <>
              <header className={styles.header}>
                <span className={styles.alertIcon} data-tone={tone}>
                  <Icon name="triangle-alert" size="lg" />
                </span>
                <Heading slot="title" className={styles.title}>
                  {title}
                </Heading>
              </header>
              <div className={styles.body}>{children}</div>
              <footer className={styles.footer}>
                {/* eslint-disable-next-line jsx-a11y/no-autofocus -- APG alertdialog: initial focus on the least destructive action. */}
                <Button variant="secondary" onPress={close} autoFocus>
                  {cancelLabel ?? t('dialog.cancel')}
                </Button>
                <Button
                  variant={tone === 'danger' ? 'danger' : 'primary'}
                  isPending={isPending}
                  onPress={onConfirm}
                >
                  {confirmLabel}
                </Button>
              </footer>
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
