import type { PlainDate } from '@synqroy/core';
import { parseDate } from '@internationalized/date';
import { useMemo, useState, type ReactNode } from 'react';
import {
  DateField as AriaDateField,
  DateInput as AriaDateInput,
  DateSegment,
  DialogTrigger,
} from 'react-aria-components';
import { MiniCalendar } from '../calendar/MiniCalendar.js';
import { IconButton } from '../forms/Button.js';
import { FieldHelp, FieldLabel, fieldStyles } from '../forms/Field.js';
import { ComboBox } from '../forms/Select.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Popover } from '../overlays/Popover.js';
import { cx, defined } from '../utils/props.js';
import styles from './editors.module.css';
import { formatTime, parseTimeText, timeSuggestions } from './time-text.js';

interface BaseProps {
  readonly label: string;
  readonly description?: string | undefined;
  readonly errorMessage?: string | undefined;
  readonly className?: string | undefined;
}

export interface TimeInputProps extends BaseProps {
  /** `HH:mm`, 24-hour. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hour12?: boolean | undefined;
  readonly stepMinutes?: number | undefined;
}

/** Time entry that accepts typed text such as "4p" or "16:30", with suggestions. */
export function TimeInput({
  value,
  onChange,
  hour12 = false,
  stepMinutes = 30,
  label,
  description,
  errorMessage,
  className,
}: TimeInputProps): ReactNode {
  const [text, setText] = useState<string | null>(null);
  const options = useMemo(
    () => timeSuggestions(stepMinutes).map((v) => ({ id: v, label: formatTime(v, hour12) })),
    [stepMinutes, hour12],
  );
  const shown = text ?? formatTime(value, hour12);
  const commit = (): void => {
    if (text === null) return;
    const parsed = parseTimeText(text);
    if (parsed !== null) onChange(parsed);
    setText(null);
  };
  return (
    <ComboBox
      label={label}
      options={options}
      allowsCustomValue
      inputValue={shown}
      onInputChange={setText}
      value={null}
      onChange={(key) => {
        if (key !== null) onChange(String(key));
        setText(null);
      }}
      onBlur={commit}
      {...defined({ description, errorMessage, className })}
    />
  );
}

/** UTC offset of `zone` at `at`, e.g. "UTC+05:30". */
export function zoneOffsetLabel(zone: string, at: Date = new Date()): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName');
  const raw = part?.value ?? 'GMT';
  // ICU spells zero as either "GMT" or "GMT+00:00" depending on version.
  return /^GMT([+-]00:00)?$/.test(raw) ? 'UTC' : raw.replace('GMT', 'UTC');
}

export interface ZonePickerProps extends BaseProps {
  readonly value: string;
  readonly onChange: (zone: string) => void;
  /** The user's own zone, listed first. */
  readonly userZone?: string | undefined;
}

/** Searchable IANA zone list showing offset and city, with the user's zone first. */
export function ZonePicker({
  value,
  onChange,
  userZone,
  label,
  description,
  errorMessage,
  className,
}: ZonePickerProps): ReactNode {
  const options = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone');
    const ordered = userZone !== undefined ? [userZone, ...all.filter((z) => z !== userZone)] : all;
    return ordered.map((z) => ({
      id: z,
      label: `${(z.split('/').pop() ?? z).replaceAll('_', ' ')} (${zoneOffsetLabel(z)})`,
      description: z,
    }));
  }, [userZone]);
  return (
    <ComboBox
      label={label}
      options={options}
      value={value}
      onChange={(key) => {
        if (key !== null) onChange(String(key));
      }}
      {...defined({ description, errorMessage, className })}
    />
  );
}

export interface DateInputProps extends BaseProps {
  readonly value: PlainDate;
  readonly onChange: (value: PlainDate) => void;
  readonly isRequired?: boolean | undefined;
  readonly isDisabled?: boolean | undefined;
}

/**
 * Date entry as locale-ordered segments (typed or arrowed), plus a calendar popover (prompt 03
 * §6). The value is always a complete `PlainDate`; a cleared segment keeps the last one.
 */
export function DateInput({
  value,
  onChange,
  isRequired,
  isDisabled,
  label,
  description,
  errorMessage,
  className,
}: DateInputProps): ReactNode {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <AriaDateField
      value={parseDate(value)}
      onChange={(d) => {
        if (d !== null) onChange(d.toString() as PlainDate);
      }}
      isRequired={isRequired ?? false}
      isDisabled={isDisabled ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={cx(fieldStyles.field, className)}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <div className={fieldStyles.box}>
        <AriaDateInput className={styles.segments}>
          {(segment) => <DateSegment segment={segment} className={styles.segment} />}
        </AriaDateInput>
        <DialogTrigger isOpen={open} onOpenChange={setOpen}>
          <IconButton icon="calendar" label={t('date.choose')} isDisabled={isDisabled ?? false} />
          <Popover label={t('date.choose')} placement="bottom end">
            <MiniCalendar
              label={label}
              value={value}
              onChange={(d) => {
                onChange(d);
                setOpen(false);
              }}
            />
          </Popover>
        </DialogTrigger>
      </div>
      <FieldHelp description={description} errorMessage={errorMessage} />
    </AriaDateField>
  );
}
