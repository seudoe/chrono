import type { ReactNode } from 'react';
import {
  Group,
  Input,
  NumberField as AriaNumberField,
  type NumberFieldProps as AriaNumberFieldProps,
  TextArea as AriaTextArea,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
  Button as AriaButton,
} from 'react-aria-components';
import { Icon } from '../icons/Icon.js';
import { defined } from '../utils/props.js';
import { type FieldBaseProps, FieldHelp, FieldLabel, fieldStyles as styles } from './Field.js';

type TextFieldBase = Omit<
  AriaTextFieldProps,
  'className' | 'style' | 'children' | 'isInvalid' | 'validationBehavior'
> &
  FieldBaseProps;

export interface TextFieldProps extends TextFieldBase {
  readonly placeholder?: string | undefined;
}

/** Single-line text input with visible label, description and error text. */
export function TextField({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  placeholder,
  ...rest
}: TextFieldProps): ReactNode {
  return (
    <AriaTextField
      {...rest}
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[styles.field, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <div className={styles.box}>
        <Input className={styles.input} {...defined({ placeholder })} />
      </div>
      <FieldHelp description={description} errorMessage={errorMessage} />
    </AriaTextField>
  );
}

export type TextAreaProps = TextFieldProps;

/** Multi-line text input that grows with its content (up to a limit, then scrolls). */
export function TextArea({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  placeholder,
  ...rest
}: TextAreaProps): ReactNode {
  return (
    <AriaTextField
      {...rest}
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[styles.field, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <div className={styles.box}>
        <AriaTextArea
          className={`${styles.input} ${styles.textarea}`}
          {...defined({ placeholder })}
        />
      </div>
      <FieldHelp description={description} errorMessage={errorMessage} />
    </AriaTextField>
  );
}

export type NumberFieldProps = Omit<
  AriaNumberFieldProps,
  'className' | 'style' | 'children' | 'isInvalid' | 'validationBehavior'
> &
  FieldBaseProps;

/**
 * Number input: locale-aware parsing and formatting, arrow keys and the stepper buttons step by
 * `step` (React Aria labels the steppers in the current locale).
 */
export function NumberField({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  ...rest
}: NumberFieldProps): ReactNode {
  return (
    <AriaNumberField
      {...rest}
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[styles.field, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <Group className={styles.box}>
        <Input className={`${styles.input} kalends-tabular`} />
        <AriaButton slot="decrement" className={styles.inlineButton}>
          <Icon name="minus" size="sm" />
        </AriaButton>
        <AriaButton slot="increment" className={styles.inlineButton}>
          <Icon name="plus" size="sm" />
        </AriaButton>
      </Group>
      <FieldHelp description={description} errorMessage={errorMessage} />
    </AriaNumberField>
  );
}
