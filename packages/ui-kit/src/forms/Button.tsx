import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
  ToggleButton,
  type ToggleButtonProps,
} from 'react-aria-components';
import { Spinner } from '../feedback/Spinner.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { Tooltip } from '../overlays/Tooltip.js';
import styles from './button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends Omit<AriaButtonProps, 'children' | 'className' | 'style'> {
  readonly variant?: ButtonVariant | undefined;
  /** Leading icon (decorative: the label says what the button does). */
  readonly icon?: IconName | undefined;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/**
 * Action button (UI-guide §13). `isPending` shows a spinner over the label, keeping the button's
 * width and focus; React Aria announces the pending state.
 */
export function Button({
  variant = 'secondary',
  icon,
  children,
  className,
  ...rest
}: ButtonProps): ReactNode {
  return (
    <AriaButton
      {...rest}
      className={[styles.button, styles[variant], className].filter(Boolean).join(' ')}
    >
      {({ isPending }) => (
        <>
          <span className={styles.label}>
            {icon && <Icon name={icon} size="sm" />}
            {children}
          </span>
          {isPending && (
            <span className={styles.spinner}>
              <Spinner size="sm" decorative />
            </span>
          )}
        </>
      )}
    </AriaButton>
  );
}

export interface IconButtonProps extends Omit<
  AriaButtonProps,
  'children' | 'className' | 'style' | 'aria-label'
> {
  readonly icon: IconName;
  /** Required: the accessible name, also shown as the tooltip. */
  readonly label: string;
  readonly variant?: Exclude<ButtonVariant, 'primary' | 'danger'> | undefined;
  /** Suppress the tooltip (e.g. when a visible label sits next to it). */
  readonly hideTooltip?: boolean | undefined;
  readonly className?: string | undefined;
}

/** Icon-only button: the label is required and doubles as the tooltip (never the only cue). */
export function IconButton({
  icon,
  label,
  variant = 'ghost',
  hideTooltip = false,
  className,
  ...rest
}: IconButtonProps): ReactNode {
  const button = (
    <AriaButton
      {...rest}
      aria-label={label}
      className={[styles.button, styles[variant], styles.iconOnly, className]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon name={icon} size="md" />
    </AriaButton>
  );
  return hideTooltip ? button : <Tooltip content={label}>{button}</Tooltip>;
}

export interface ToggleIconButtonProps extends Omit<
  ToggleButtonProps,
  'children' | 'className' | 'style' | 'aria-label'
> {
  readonly icon: IconName;
  readonly label: string;
  readonly className?: string | undefined;
}

/** Icon-only toggle (`aria-pressed`), e.g. "Show week numbers" in a toolbar. */
export function ToggleIconButton({
  icon,
  label,
  className,
  ...rest
}: ToggleIconButtonProps): ReactNode {
  return (
    <Tooltip content={label}>
      <ToggleButton
        {...rest}
        aria-label={label}
        className={[styles.button, styles.ghost, styles.iconOnly, className]
          .filter(Boolean)
          .join(' ')}
      >
        <Icon name={icon} size="md" />
      </ToggleButton>
    </Tooltip>
  );
}

export const buttonStyles = styles;
