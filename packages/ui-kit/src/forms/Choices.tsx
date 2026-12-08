import type { ReactNode } from 'react';
import {
  CheckboxButton,
  CheckboxField,
  type CheckboxFieldProps,
  Label,
  RadioButton,
  RadioField,
  RadioGroup as AriaRadioGroup,
  type RadioGroupProps as AriaRadioGroupProps,
  Slider as AriaSlider,
  type SliderProps as AriaSliderProps,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  SwitchButton,
  SwitchField,
  type SwitchFieldProps,
  ToggleButton,
  ToggleButtonGroup,
  type Key,
} from 'react-aria-components';
import { Icon, type IconName } from '../icons/Icon.js';
import { defined } from '../utils/props.js';
import { type FieldBaseProps, FieldHelp, FieldLabel, fieldStyles } from './Field.js';
import styles from './choice.module.css';

export interface CheckboxProps extends Omit<
  CheckboxFieldProps,
  'className' | 'style' | 'children'
> {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/**
 * Checkbox. `isIndeterminate` shows the mixed state (`aria-checked="mixed"`), used by the tree's
 * visibility checkboxes when only some descendants are checked.
 */
export function Checkbox({ children, className, ...rest }: CheckboxProps): ReactNode {
  return (
    <CheckboxField {...rest} {...defined({ className })}>
      <CheckboxButton className={styles.choice}>
        {({ isSelected, isIndeterminate }) => (
          <>
            <span className={styles.box} aria-hidden>
              {isIndeterminate ? (
                <Icon name="minus" size="xs" />
              ) : (
                isSelected && <Icon name="check" size="xs" />
              )}
            </span>
            {children}
          </>
        )}
      </CheckboxButton>
    </CheckboxField>
  );
}

export interface SwitchProps extends Omit<SwitchFieldProps, 'className' | 'style' | 'children'> {
  /** States what is on when switched on ("Show week numbers"), not "Enable". */
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/** On/off setting that applies immediately (`role="switch"`). */
export function Switch({ children, className, ...rest }: SwitchProps): ReactNode {
  return (
    <SwitchField {...rest} {...defined({ className })}>
      <SwitchButton className={styles.choice}>
        <span className={styles.track} aria-hidden>
          <span className={styles.thumb} />
        </span>
        {children}
      </SwitchButton>
    </SwitchField>
  );
}

export interface RadioOption {
  readonly id: string;
  readonly label: string;
  readonly isDisabled?: boolean | undefined;
}

export interface RadioGroupProps
  extends
    Omit<
      AriaRadioGroupProps,
      'className' | 'style' | 'children' | 'isInvalid' | 'validationBehavior'
    >,
    FieldBaseProps {
  readonly options: readonly RadioOption[];
}

/** One of a few visible choices (arrow keys move the selection). */
export function RadioGroup({
  label,
  description,
  errorMessage,
  isRequired,
  className,
  options,
  orientation = 'vertical',
  ...rest
}: RadioGroupProps): ReactNode {
  return (
    <AriaRadioGroup
      {...rest}
      orientation={orientation}
      isRequired={isRequired ?? false}
      isInvalid={errorMessage !== undefined}
      validationBehavior="aria"
      className={[styles.group, className].filter(Boolean).join(' ')}
    >
      <FieldLabel label={label} isRequired={isRequired} />
      <div className={styles.groupItems} data-orientation={orientation}>
        {options.map((o) => (
          <RadioField key={o.id} value={o.id} isDisabled={o.isDisabled ?? false}>
            <RadioButton className={styles.choice}>
              <span className={styles.radio} aria-hidden />
              {o.label}
            </RadioButton>
          </RadioField>
        ))}
      </div>
      <FieldHelp description={description} errorMessage={errorMessage} />
    </AriaRadioGroup>
  );
}

export interface Segment<K extends Key = string> {
  readonly id: K;
  readonly label: string;
  readonly icon?: IconName | undefined;
}

export interface SegmentedControlProps<K extends Key = string> {
  /** Accessible name of the group ("View"). */
  readonly label: string;
  readonly segments: readonly Segment<K>[];
  readonly value: K;
  readonly onChange: (value: K) => void;
  readonly isDisabled?: boolean | undefined;
  readonly className?: string | undefined;
}

/**
 * Exactly one of a few options, shown as joined buttons (e.g. the view switcher). Arrow keys move
 * between segments; Space/Enter selects. There is always a selection.
 */
export function SegmentedControl<K extends Key = string>({
  label,
  segments,
  value,
  onChange,
  isDisabled = false,
  className,
}: SegmentedControlProps<K>): ReactNode {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={new Set<Key>([value])}
      onSelectionChange={(keys) => {
        const [next] = keys;
        if (next !== undefined && next !== value) onChange(next as K);
      }}
      isDisabled={isDisabled}
      className={[styles.segmented, className].filter(Boolean).join(' ')}
    >
      {segments.map((s) => (
        <ToggleButton key={s.id} id={s.id} className={styles.segment}>
          {s.icon && <Icon name={s.icon} size="sm" />}
          {s.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export interface SliderProps
  extends
    Omit<AriaSliderProps<number>, 'className' | 'style' | 'children'>,
    Pick<FieldBaseProps, 'label' | 'className'> {}

/** Single-value slider with a visible label and the formatted value as output. */
export function Slider({ label, className, ...rest }: SliderProps): ReactNode {
  return (
    <AriaSlider {...rest} className={[styles.slider, className].filter(Boolean).join(' ')}>
      <Label className={fieldStyles.label}>{label}</Label>
      <SliderOutput className={styles.sliderOutput} />
      <SliderTrack className={styles.sliderTrack}>
        <SliderThumb className={styles.sliderThumb} />
      </SliderTrack>
    </AriaSlider>
  );
}
