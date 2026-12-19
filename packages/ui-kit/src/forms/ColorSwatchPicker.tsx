import type { ReactNode } from 'react';
import {
  ColorSwatch,
  ColorSwatchPicker as AriaColorSwatchPicker,
  ColorSwatchPickerItem,
  parseColor,
} from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import type { MessageKey } from '../i18n/translator.js';
import { Icon } from '../icons/Icon.js';
import { useAppearance } from '../theme/SynqroyProvider.js';
import { ITEM_COLOR_HEX, ITEM_COLOR_IDS, type ItemColorId } from '../tokens/tokens.generated.js';
import { fieldStyles } from './Field.js';
import styles from './tags.module.css';

export interface ColorSwatchPickerProps {
  readonly label: string;
  readonly value: ItemColorId;
  readonly onChange: (id: ItemColorId) => void;
  readonly className?: string | undefined;
}

/** The colour's announced name ("Teal"). */
export const colorNameKey = (id: ItemColorId): MessageKey => `color.${id}`;

/**
 * The 16 item colours as named swatches (arrow keys move, Space/Enter selects). Each announces its
 * name; the selected one has a ring and a check mark.
 */
export function ColorSwatchPicker({
  label,
  value,
  onChange,
  className,
}: ColorSwatchPickerProps): ReactNode {
  const { t } = useI18n();
  const { theme } = useAppearance();
  const hex = (id: ItemColorId): string => ITEM_COLOR_HEX[theme][id].dot;
  const labelId = `swatch-label-${label.replace(/\W+/g, '-')}`;
  return (
    <div className={[fieldStyles.field, className].filter(Boolean).join(' ')}>
      <span id={labelId} className={fieldStyles.label}>
        {label}
      </span>
      <AriaColorSwatchPicker
        aria-labelledby={labelId}
        value={parseColor(hex(value))}
        onChange={(color) => {
          const picked = color.toString('hex').toLowerCase();
          const id = ITEM_COLOR_IDS.find((c) => hex(c).toLowerCase() === picked);
          if (id !== undefined && id !== value) onChange(id);
        }}
        className={styles.swatches}
      >
        {ITEM_COLOR_IDS.map((id) => (
          <ColorSwatchPickerItem key={id} color={hex(id)} className={styles.swatchItem}>
            {({ isSelected }) => (
              <>
                <ColorSwatch colorName={t(colorNameKey(id))} className={styles.swatch} />
                {isSelected && (
                  <span className={styles.swatchCheck}>
                    <Icon name="check" size="sm" />
                  </span>
                )}
              </>
            )}
          </ColorSwatchPickerItem>
        ))}
      </AriaColorSwatchPicker>
    </div>
  );
}
