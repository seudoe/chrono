import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  type ComboBoxProps as AriaComboBoxProps,
  Input,
  ListBox,
  ListBoxItem,
  Select as AriaSelect,
  type SelectProps as AriaSelectProps,
  SelectValue,
  Text,
  type Key,
} from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { PopoverSurface } from '../overlays/Popover.js';
import { defined } from '../utils/props.js';
import { type FieldBaseProps, FieldHelp, FieldLabel, fieldStyles } from './Field.js';
import styles from './listbox.module.css';

/** One choice of a Select or ComboBox. */
export interface Option<K extends Key = string> {
  readonly id: K;
  readonly label: string;
  /** Second line under the label. */
  readonly description?: string | undefined;
  readonly icon?: IconName | undefined;
  readonly isDisabled?: boolean | undefined;
}

function OptionItem<K extends Key>({ option }: { readonly option: Option<K> }): ReactNode {
  return (
    <ListBoxItem
      id={option.id}
      textValue={option.label}
      isDisabled={option.isDisabled ?? false}
      className={styles.option}
    >
      {option.icon && <Icon name={option.icon} size="sm" />}
      <span className={styles.value}>
        <Text slot="label">{option.label}</Text>
        {option.description !== undefined && (
          <>
            <br />
            <Text slot="description" className={styles.description}>
              {option.description}
            </Text>
          </>
        )}
      </span>
      <Icon name="check" size="sm" className={styles.check} />
    </ListBoxItem>
  );
}

export interface SelectProps<K extends Key = string>
  extends
    Omit<
      AriaSelectProps<Option<K>>,
      | 'className'
      | 'style'
      | 'children'
      | 'isInvalid'
      | 'validationBehavior'
      | 'items'
      | 'placeholder'
    >,
    FieldBaseProps {
  readonly options: readonly Option<K>[];
  readonly placeholder?: string | undefined;
}

/** Pick one of a short list (UI-guide §14: a few known choices). Type-ahead works when closed. */
export function Select<K extends Key = string>({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  options,
  placeholder,
  ...rest
}: SelectProps<K>): ReactNode {
  const { t } = useI18n();
  return (
    <AriaSelect
      {...rest}
      placeholder={placeholder ?? t('select.placeholder')}
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[fieldStyles.field, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <AriaButton className={`${fieldStyles.box} ${styles.trigger}`}>
        <SelectValue className={styles.triggerValue} />
        <Icon name="chevron-down" size="sm" />
      </AriaButton>
      <FieldHelp description={description} errorMessage={errorMessage} />
      <PopoverSurface placement="bottom start">
        <ListBox items={options} className={styles.listbox}>
          {(option) => <OptionItem option={option} />}
        </ListBox>
      </PopoverSurface>
    </AriaSelect>
  );
}

export interface ComboBoxProps<K extends Key = string>
  extends
    Omit<
      AriaComboBoxProps<Option<K>>,
      | 'className'
      | 'style'
      | 'children'
      | 'isInvalid'
      | 'validationBehavior'
      | 'items'
      | 'defaultItems'
    >,
    FieldBaseProps {
  /** Options, filtered by the input (contains, case- and accent-insensitive). */
  readonly options: readonly Option<K>[];
  readonly placeholder?: string | undefined;
}

/** Text input with a filtered list of suggestions (APG combobox). */
export function ComboBox<K extends Key = string>({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  options,
  placeholder,
  ...rest
}: ComboBoxProps<K>): ReactNode {
  const { t } = useI18n();
  return (
    <AriaComboBox
      {...rest}
      defaultItems={options}
      allowsEmptyCollection
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[fieldStyles.field, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <div className={fieldStyles.box}>
        <Input className={fieldStyles.input} {...defined({ placeholder })} />
        <AriaButton className={fieldStyles.inlineButton} aria-label={t('combobox.showSuggestions')}>
          <Icon name="chevron-down" size="sm" />
        </AriaButton>
      </div>
      <FieldHelp description={description} errorMessage={errorMessage} />
      <PopoverSurface placement="bottom start">
        <ListBox
          className={styles.listbox}
          renderEmptyState={() => <div className={styles.empty}>{t('combobox.noMatches')}</div>}
        >
          {(option: Option<K>) => <OptionItem option={option} />}
        </ListBox>
      </PopoverSurface>
    </AriaComboBox>
  );
}
