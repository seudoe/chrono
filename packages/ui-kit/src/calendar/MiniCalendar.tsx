import { dateInZone, instantFromEpochMs, type PlainDate } from '@synqroy/core';
import { type ReactNode, useRef, useState } from 'react';
import { IconButton } from '../forms/Button.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { plusMonths, startOfMonth } from './dates.js';
import { dateFormat, plainDateToUtc } from './format.js';
import { MiniMonth } from './MiniMonth.js';
import styles from './mini-calendar.module.css';
import { useCalendarSettings } from './settings.js';
import { useDateFocus } from './useDateFocus.js';
import { useNow } from './useNow.js';
import type { VisibleRange } from './views.js';

export interface MiniCalendarProps {
  /** The selected date (the main view's date). */
  readonly value: PlainDate;
  readonly onChange: (date: PlainDate) => void;
  /** Dates the main view shows, tinted. */
  readonly highlight?: VisibleRange | undefined;
  /** Items per day (`YYYY-MM-DD` → count), shown as dots and spoken as counts. */
  readonly counts?: ReadonlyMap<string, number> | undefined;
  readonly label: string;
  readonly now?: number | undefined;
}

const MONTH_YEAR: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' };

/**
 * Date picker under the explorer (prompt 03 §5.2): APG date-grid keys (UI guide §24), dots
 * for days with items, the main view's range tinted. One of several ways to reach a date, not
 * the only one. Arrows past the month edge page the month.
 */
export function MiniCalendar({
  value,
  onChange,
  highlight,
  counts,
  label,
  now: nowProp,
}: MiniCalendarProps): ReactNode {
  const { t, locale } = useI18n();
  const settings = useCalendarSettings();
  const now = useNow(nowProp);
  const today = dateInZone(instantFromEpochMs(now), settings.zone);
  const [month, setMonth] = useState(startOfMonth(value));
  const ref = useRef<HTMLDivElement>(null);
  const focus = useDateFocus(ref, value, settings.weekStart, onChange, (d) => {
    setMonth(startOfMonth(d));
  });

  // Follow the app's date when it changes elsewhere (toolbar, other views).
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setMonth(startOfMonth(value));
    focus.setFocused(value);
  }
  const focusStop = startOfMonth(focus.focused) === month ? focus.focused : month;
  const title = dateFormat({ locale, zone: settings.zone }, MONTH_YEAR, 'UTC').format(
    plainDateToUtc(month),
  );

  return (
    <section className={styles.mini} aria-label={label}>
      <div className={styles.header}>
        <IconButton
          icon="chevron-left"
          label={t('calendar.previousMonth')}
          onPress={() => {
            setMonth(plusMonths(month, -1));
          }}
        />
        <h2 className={styles.title} aria-live="polite">
          {title}
        </h2>
        <IconButton
          icon="chevron-right"
          label={t('calendar.nextMonth')}
          onPress={() => {
            setMonth(plusMonths(month, 1));
          }}
        />
      </div>
      {/* Keyboard for the grid below (roving tabindex over its days). */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above */}
      <div ref={ref} onKeyDown={focus.onKeyDown}>
        <MiniMonth
          month={month}
          weekStart={settings.weekStart}
          focusedDate={focusStop}
          selectedDate={value}
          today={today}
          counts={counts}
          highlight={highlight}
          onSelect={(d) => {
            focus.setFocused(d);
            onChange(d);
          }}
        />
      </div>
    </section>
  );
}
