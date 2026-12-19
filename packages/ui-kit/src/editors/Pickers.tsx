import {
  AVAILABILITIES,
  type Availability,
  PRIORITIES,
  type Priority,
  SEMANTIC_TYPES,
  type SemanticType,
  STATUS_MATRIX,
  type Status,
} from '@synqroy/core';
import type { ReactNode } from 'react';
import { type Option, Select } from '../forms/Select.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { availabilityGlyph, priorityGlyph, typeGlyph } from '../icons/Icon.js';
import { defined } from '../utils/props.js';

interface PickerProps<V> {
  readonly value: V;
  readonly onChange: (value: V) => void;
  /** Overrides the default visible label. */
  readonly label?: string | undefined;
  readonly description?: string | undefined;
  readonly errorMessage?: string | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly className?: string | undefined;
}

function Picker<K extends string>({
  label,
  options,
  value,
  onChange,
  description,
  errorMessage,
  isDisabled,
  className,
}: Omit<PickerProps<K>, 'label'> & {
  readonly label: string;
  readonly options: readonly Option<K>[];
}): ReactNode {
  return (
    <Select<K>
      label={label}
      options={options}
      value={value}
      onChange={(key) => {
        if (key !== null) onChange(key as K);
      }}
      isDisabled={isDisabled ?? false}
      {...defined({ description, errorMessage, className })}
    />
  );
}

export interface StatusPickerProps extends PickerProps<Status> {
  /** Only statuses this type allows are offered (core STATUS_MATRIX). */
  readonly type: SemanticType;
}

/** Status of an item, filtered to what its semantic type allows (prompt 03 §6). */
export function StatusPicker({ type, label, ...rest }: StatusPickerProps): ReactNode {
  const { t } = useI18n();
  const options = STATUS_MATRIX[type].map((s) => ({ id: s, label: t(`status.${s}`) }));
  return <Picker label={label ?? t('picker.status')} options={options} {...rest} />;
}

/** Semantic type, each with a one-line explanation (prompt 03 §6). */
export function SemanticTypePicker({ label, ...rest }: PickerProps<SemanticType>): ReactNode {
  const { t } = useI18n();
  const options = SEMANTIC_TYPES.map((s) => ({
    id: s,
    label: t(`type.${s}`),
    description: t(`typeHelp.${s}`),
    icon: typeGlyph(s),
  }));
  return <Picker label={label ?? t('picker.type')} options={options} {...rest} />;
}

/** Availability (free/busy), with what each means to others. */
export function AvailabilityPicker({ label, ...rest }: PickerProps<Availability>): ReactNode {
  const { t } = useI18n();
  const options = AVAILABILITIES.map((a) => ({
    id: a,
    label: t(`availability.${a}`),
    description: t(`availability.help.${a}`),
    icon: availabilityGlyph(a),
  }));
  return <Picker label={label ?? t('picker.availability')} options={options} {...rest} />;
}

/** Priority 0–4 with its glyph; RAC keys are strings, so priorities round-trip through them. */
export function PriorityPicker({
  label,
  value,
  onChange,
  ...rest
}: PickerProps<Priority>): ReactNode {
  const { t } = useI18n();
  const options = PRIORITIES.map((p) => ({
    id: String(p),
    label: t(`priority.${String(p)}` as `priority.${Priority}`),
    ...defined({ icon: priorityGlyph(p) }),
  }));
  return (
    <Picker
      label={label ?? t('picker.priority')}
      options={options}
      value={String(value)}
      onChange={(k) => {
        onChange(Number(k) as Priority);
      }}
      {...rest}
    />
  );
}
