import { type PlainDate, UTC } from '@synqroy/core';
import { memo, type ReactNode, useId } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import {
  daysInMonth,
  diffDays,
  makeDate,
  monthOf,
  plusDays,
  startOfWeek,
  yearOf,
} from './dates.js';
import { dateFormat, plainDateToUtc } from './format.js';
import styles from './mini.module.css';

export interface MiniMonthProps {
  /** Any date in the month. */
  readonly month: PlainDate;
  readonly weekStart: number;
  /** The roving focus stop, when it is in this month. */
  readonly focusedDate?: PlainDate | undefined;
  readonly selectedDate?: PlainDate | undefined;
  readonly today: PlainDate;
  /** Items per day: dots (mini calendar) or heat levels (year view). */
  readonly counts?: ReadonlyMap<string, number> | undefined;
  readonly marker?: 'dot' | 'heat' | undefined;
  /** Dates shown by the main view, tinted. */
  readonly highlight?: { readonly start: PlainDate; readonly days: number } | undefined;
  /** Visible month heading (the year view shows it; the mini calendar has its own). */
  readonly showHeading?: boolean | undefined;
  readonly onSelect: (date: PlainDate, clickCount: number) => void;
  readonly onDoubleSelect?: ((date: PlainDate) => void) | undefined;
}

/** Heat level for a count: shape (dot size, ring) as well as colour. */
export const heatLevel = (count: number): 0 | 1 | 2 | 3 | 4 =>
  count <= 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;

const MONTH_YEAR: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' };
const WEEKDAY_NARROW: Intl.DateTimeFormatOptions = { weekday: 'narrow' };
const WEEKDAY_LONG: Intl.DateTimeFormatOptions = { weekday: 'long' };
const FULL: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};

/**
 * One month as a date grid (`table` with `role="grid"`), shared by the mini calendar and the
 * year view. Days outside the month are blank. Each day is named in full with its item count
 * ("Tuesday 10 March 2026, 3 items"); the dot or heat marker repeats that visually.
 */
export const MiniMonth = memo(function MiniMonth({
  month,
  weekStart,
  focusedDate,
  selectedDate,
  today,
  counts,
  marker = 'dot',
  highlight,
  showHeading = false,
  onSelect,
  onDoubleSelect,
}: MiniMonthProps): ReactNode {
  const { t, locale } = useI18n();
  const headingId = useId();
  const ctx = { locale, zone: UTC };
  const y = yearOf(month);
  const m = monthOf(month);
  const first = makeDate(y, m, 1);
  const start = startOfWeek(first, weekStart);
  const length = daysInMonth(y, m);
  const weeks = Math.ceil((diffDays(start, first) + length) / 7);
  const full = dateFormat(ctx, FULL, 'UTC');
  const narrow = dateFormat(ctx, WEEKDAY_NARROW, 'UTC');
  const long = dateFormat(ctx, WEEKDAY_LONG, 'UTC');
  const title = dateFormat(ctx, MONTH_YEAR, 'UTC').format(plainDateToUtc(first));
  const inHighlight = (d: PlainDate): boolean => {
    if (!highlight) return false;
    const i = diffDays(highlight.start, d);
    return i >= 0 && i < highlight.days;
  };

  return (
    <div className={styles.month}>
      <div id={headingId} className={showHeading ? styles.monthHeading : 'synqroy-visually-hidden'}>
        {title}
      </div>
      {/* A table with grid semantics is the APG date-grid pattern. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role -- see above */}
      <table role="grid" aria-labelledby={headingId} className={styles.table}>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, i) => {
              const d = plusDays(start, i);
              return (
                <th key={d} scope="col" className={styles.weekday}>
                  <span aria-hidden>{narrow.format(plainDateToUtc(d))}</span>
                  <span className="synqroy-visually-hidden">{long.format(plainDateToUtc(d))}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: weeks }, (_, w) => (
            <tr key={w}>
              {Array.from({ length: 7 }, (_, c) => {
                const d = plusDays(start, w * 7 + c);
                if (monthOf(d) !== m)
                  return <td key={d} role="gridcell" className={styles.blank} />;
                const count = counts?.get(d) ?? 0;
                const level = heatLevel(count);
                const spoken =
                  full.format(plainDateToUtc(d)) +
                  (count > 0 ? t('list.separator') + t('calendar.itemCount', { count }) : '');
                return (
                  // Keyboard lives on the owning component (roving tabindex across months).

                  <td
                    key={d}
                    role="gridcell"
                    className={styles.day}
                    data-date={d}
                    data-level={marker === 'heat' ? level : undefined}
                    data-has-items={marker === 'dot' && count > 0 ? '' : undefined}
                    data-highlight={inHighlight(d) || undefined}
                    aria-selected={d === selectedDate}
                    aria-current={d === today ? 'date' : undefined}
                    tabIndex={d === focusedDate ? 0 : -1}
                    onClick={(e) => {
                      onSelect(d, e.detail);
                    }}
                    onDoubleClick={() => {
                      onDoubleSelect?.(d);
                    }}
                  >
                    <span aria-hidden className={styles.number}>
                      {Number(d.slice(8, 10))}
                    </span>
                    <span className="synqroy-visually-hidden">{spoken}</span>
                    {(marker === 'heat' ? level > 0 : count > 0) && (
                      <span aria-hidden className={styles.marker} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});
