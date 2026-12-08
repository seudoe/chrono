import type { ReactNode } from 'react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import styles from './pick.module.css';

export interface PickDialogProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Accessible name of the dialog. */
  readonly label: string;
  readonly children: ReactNode;
}

/**
 * The palette frame: a modal near the top of the window (VS Code placement). Esc or a click
 * outside closes it, focus returns to whatever opened it. It holds no unsaved input worth
 * protecting, so outside clicks may dismiss it (unlike `Dialog`).
 */
export function PickDialog({ isOpen, onOpenChange, label, children }: PickDialogProps): ReactNode {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className={styles.overlay}
    >
      <Modal className={styles.modal}>
        <Dialog aria-label={label} className={styles.dialog}>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
