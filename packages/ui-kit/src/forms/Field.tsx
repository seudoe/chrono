import { type ReactNode, useId } from 'react';
import { FieldError, Label, Text } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import styles from './field.module.css';

/** Props every labelled field shares (UI-guide §14: the label is always visible). */
export interface FieldBaseProps {
  /** Visible label; also the accessible name. */
  readonly label: string;
  /** Help text under the control, linked with aria-describedby. */
  readonly description?: string | undefined;
  /** Shown as text beside the field when present; also marks the field invalid. */
  readonly errorMessage?: string | undefined;
  readonly className?: string | undefined;
}

/** The label of a React Aria field, with the "required" marker as text (not only an asterisk). */
export function FieldLabel({
  label,
  isRequired,
}: {
  readonly label: string;
  readonly isRequired?: boolean | undefined;
}): ReactNode {
  const { t } = useI18n();
  return (
    <Label className={styles.label}>
      {label}
      {isRequired && <span className={styles.required}>{t('field.required')}</span>}
    </Label>
  );
}

/** Description and error text of a React Aria field (wired to the control by React Aria). */
export function FieldHelp({
  description,
  errorMessage,
}: Pick<FieldBaseProps, 'description' | 'errorMessage'>): ReactNode {
  return (
    <>
      {description !== undefined && (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      )}
      <FieldError className={styles.error}>
        <Icon name="circle-alert" size="sm" />
        {errorMessage}
      </FieldError>
    </>
  );
}

/** ARIA props handed to a custom control inside `Field`. */
export interface FieldControlProps {
  readonly id: string;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-invalid': true | undefined;
  readonly 'aria-required': true | undefined;
}

export interface FieldProps extends FieldBaseProps {
  readonly isRequired?: boolean | undefined;
  readonly children: (control: FieldControlProps) => ReactNode;
}

/**
 * Label + description + error for a control that is not a React Aria field (UI-guide §14–15).
 * The render function receives the id and ARIA wiring for the control.
 */
export function Field({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  children,
}: FieldProps): ReactNode {
  const { t } = useI18n();
  const id = useId();
  const descId = `${id}-description`;
  const errorId = `${id}-error`;
  const describedBy =
    [description !== undefined && descId, errorMessage !== undefined && errorId]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className={[styles.field, className].filter(Boolean).join(' ')}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {isRequired && <span className={styles.required}>{t('field.required')}</span>}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': errorMessage !== undefined ? true : undefined,
        'aria-required': isRequired ? true : undefined,
      })}
      {description !== undefined && (
        <p id={descId} className={styles.description}>
          {description}
        </p>
      )}
      {errorMessage !== undefined && (
        <p id={errorId} className={styles.error}>
          <Icon name="circle-alert" size="sm" />
          {errorMessage}
        </p>
      )}
    </div>
  );
}

export const fieldStyles = styles;
