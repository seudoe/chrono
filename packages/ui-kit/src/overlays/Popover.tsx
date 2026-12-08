import type { ReactNode } from 'react';
import {
  Dialog as AriaDialog,
  Popover as AriaPopover,
  type PopoverProps as AriaPopoverProps,
} from 'react-aria-components';
import styles from './overlays.module.css';

export interface PopoverProps extends Omit<AriaPopoverProps, 'children' | 'className' | 'style'> {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/** Bare styled popover surface (used by Select, ComboBox, menus and pickers). */
export function PopoverSurface({ children, className, ...rest }: PopoverProps): ReactNode {
  return (
    <AriaPopover
      offset={4}
      {...rest}
      className={[styles.popover, className].filter(Boolean).join(' ')}
    >
      {children}
    </AriaPopover>
  );
}

export interface DialogPopoverProps extends PopoverProps {
  /** Accessible name of the popover dialog. */
  readonly label: string;
}

/**
 * Non-modal popover containing interactive content (a dialog): focus moves in, Esc closes and
 * focus returns to the trigger. Use inside React Aria's `DialogTrigger`.
 */
export function Popover({ label, children, className, ...rest }: DialogPopoverProps): ReactNode {
  return (
    <PopoverSurface {...rest} {...(className !== undefined && { className })}>
      <AriaDialog aria-label={label} className={styles.popoverBody}>
        {children}
      </AriaDialog>
    </PopoverSurface>
  );
}
