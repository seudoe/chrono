import { type KeyboardEvent, type ReactNode, useState } from 'react';
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  Input,
  ListBox,
  ListBoxItem,
  Tag,
  TagGroup,
  TagList,
} from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import { PopoverSurface } from '../overlays/Popover.js';
import { defined } from '../utils/props.js';
import { FieldLabel, fieldStyles, type FieldBaseProps } from './Field.js';
import listStyles from './listbox.module.css';
import styles from './tags.module.css';

export interface TagInputProps extends FieldBaseProps {
  readonly isDisabled?: boolean | undefined;
  readonly value: readonly string[];
  readonly onChange: (tags: readonly string[]) => void;
  /** Autocomplete suggestions (existing tags). */
  readonly suggestions?: readonly string[] | undefined;
  readonly placeholder?: string | undefined;
}

const normalise = (s: string): string => s.trim().toLocaleLowerCase();

/**
 * Tags with autocomplete. Enter adds the typed text or the highlighted suggestion; duplicates are
 * refused case-insensitively ("Work" = "work") with a message. Each tag has a remove button;
 * Backspace/Delete on a focused tag removes it.
 */
export function TagInput({
  label,
  description,
  errorMessage,
  isDisabled,
  className,
  value,
  onChange,
  suggestions = [],
  placeholder,
}: TagInputProps): ReactNode {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const taken = new Set(value.map(normalise));
  // Filtered here (not by the combobox) so an empty input shows no list: after a tag is added
  // and the input clears, the suggestions don't pop open again.
  const query = normalise(input);
  const matches =
    query === ''
      ? []
      : suggestions.filter((s) => !taken.has(normalise(s)) && normalise(s).includes(query));

  const add = (raw: string): void => {
    const tag = raw.trim();
    if (tag === '') return;
    if (taken.has(normalise(tag))) {
      setNotice(t('tagInput.duplicate', { tag }));
      return;
    }
    setNotice(undefined);
    onChange([...value, tag]);
    setInput('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    // A highlighted suggestion is handled by the combobox (onSelectionChange); otherwise add the text.
    if (e.key === 'Enter' && e.currentTarget.getAttribute('aria-activedescendant') === null) {
      e.preventDefault();
      add(input);
    }
  };

  return (
    <div className={[fieldStyles.field, className].filter(Boolean).join(' ')}>
      <AriaComboBox
        allowsCustomValue
        inputValue={input}
        onInputChange={(v) => {
          setInput(v);
          setNotice(undefined);
        }}
        value={null}
        onChange={(key) => {
          if (key !== null) add(String(key));
        }}
        items={matches.map((s) => ({ id: s }))}
        isDisabled={isDisabled ?? false}
        isInvalid={errorMessage !== undefined}
        className={fieldStyles.field}
      >
        <FieldLabel label={label} />
        <div className={fieldStyles.box}>
          <Input
            className={fieldStyles.input}
            {...defined({ placeholder })}
            onKeyDown={onKeyDown}
          />
        </div>
        <PopoverSurface placement="bottom start">
          <ListBox className={listStyles.listbox}>
            {(item: { id: string }) => (
              <ListBoxItem id={item.id} className={listStyles.option}>
                {item.id}
              </ListBoxItem>
            )}
          </ListBox>
        </PopoverSurface>
      </AriaComboBox>
      {value.length > 0 && (
        <TagGroup
          aria-label={t('tagInput.current', { label })}
          onRemove={(keys) => {
            onChange(value.filter((tag) => !keys.has(tag)));
          }}
        >
          <TagList className={styles.tags}>
            {value.map((tag) => (
              <Tag key={tag} id={tag} textValue={tag} className={styles.tag}>
                {tag}
                {/* React Aria names it "Remove <tag>" by appending the tag via aria-labelledby. */}
                <AriaButton
                  slot="remove"
                  className={styles.remove}
                  aria-label={t('tagInput.remove')}
                >
                  <Icon name="x" size="xs" />
                </AriaButton>
              </Tag>
            ))}
          </TagList>
        </TagGroup>
      )}
      {description !== undefined && <p className={fieldStyles.description}>{description}</p>}
      <p className={styles.status} aria-live="polite">
        {notice}
      </p>
      {errorMessage !== undefined && (
        <p className={fieldStyles.error}>
          <Icon name="circle-alert" size="sm" />
          {errorMessage}
        </p>
      )}
    </div>
  );
}
