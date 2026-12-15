import { memo, type ReactNode, useRef, useState } from 'react';
import { Heading } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Popover } from '../overlays/Popover.js';
import { cx } from '../utils/props.js';
import { EventRow } from './EventRow.js';
import type { CalendarEntry } from './model.js';
import styles from './more.module.css';

export interface MoreEntriesProps {
  readonly entries: readonly CalendarEntry[];
  /** Where they are, spoken after "+3 more" and used as the list's heading ("Tue 10 Mar"). */
  readonly context: string;
  readonly onOpenEntry?: ((entry: CalendarEntry) => void) | undefined;
  readonly focusKey?: string | undefined;
  readonly isFocusStop?: boolean | undefined;
  readonly className?: string | undefined;
}

/**
 * "+N more" for crowded cells and columns (UI guide §25.2): opens a popover listing every
 * folded entry as schedule rows, so each one can be opened (acceptance scenario 4). A plain
 * button until opened: a month can show 42 of these, and the popover machinery mounts only
 * for the open one.
 */
export const MoreEntries = memo(function MoreEntries({
  entries,
  context,
  onOpenEntry,
  focusKey,
  isFocusStop = false,
  className,
}: MoreEntriesProps): ReactNode {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const spoken = t('list.separator') + context;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={cx(styles.more, className)}
        data-key={focusKey}
        tabIndex={isFocusStop ? 0 : -1}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('calendar.moreVisible', { count: entries.length })}
        <span className="kalends-visually-hidden">{spoken}</span>
      </button>
      {open && (
        <Popover
          label={context}
          triggerRef={trigger}
          isOpen
          onOpenChange={setOpen}
          placement="bottom start"
          className={styles.popover}
        >
          <Heading slot="title" className={styles.heading}>
            {context}
          </Heading>
          <div className={styles.list}>
            {entries.map((entry) => (
              <EventRow
                key={entry.id}
                entry={entry}
                onPress={(e) => {
                  setOpen(false);
                  onOpenEntry?.(e);
                }}
              />
            ))}
          </div>
        </Popover>
      )}
    </>
  );
});
