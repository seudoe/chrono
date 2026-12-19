import type { CSSProperties, ReactNode } from 'react';
import type { Translate } from '../i18n/translator.js';
import { Icon, priorityGlyph, typeGlyph } from '../icons/Icon.js';
import styles from './calendar.module.css';
import { entryDetails } from './format.js';
import { SHADE_PERCENT, type CalendarEntry } from './model.js';

/** CSS variables that colour an entry from its item colour (blue by default). */
export function entryColorStyle(entry: CalendarEntry): CSSProperties {
  const c = entry.isPrivate ? 'graphite' : (entry.color ?? 'blue');
  const part = (name: string): string => {
    const full = `var(--item-${c}-${name})`;
    return entry.shade === undefined
      ? full
      : `color-mix(in oklab, ${full} ${String(SHADE_PERCENT[entry.shade])}%, var(--surface))`;
  };
  return {
    '--entry-fill': part('fill'),
    '--entry-border': part('border'),
    // The words stay at full strength so they can still be read.
    '--entry-text': `var(--item-${c}-text)`,
    '--entry-dot': part('dot'),
  } as CSSProperties;
}

/** Data attributes for state styling (tentative = dashed, cancelled = struck, …). */
export function entryStateAttributes(entry: CalendarEntry): Record<string, true | undefined> {
  return {
    'data-tentative': entry.tentative === true ? true : undefined,
    'data-cancelled': entry.cancelled === true ? true : undefined,
    'data-completed': entry.completed === true ? true : undefined,
    'data-private': entry.isPrivate === true ? true : undefined,
    'data-overdue': entry.overdue === true ? true : undefined,
  };
}

/**
 * Visual state glyphs (decorative: the same states are spoken by `SpokenDetails`). Type glyph
 * for non-events, priority, tentative, completed, overdue, sync, extension, read-only.
 */
export function EntryGlyphs({ entry }: { readonly entry: CalendarEntry }): ReactNode {
  if (entry.isPrivate) return null;
  const p = entry.priority;
  const priority = p === 3 || p === 4 ? priorityGlyph(p) : undefined;
  return (
    <span className={styles.glyphs} aria-hidden>
      {entry.type !== 'event' && <Icon name={typeGlyph(entry.type)} size="xs" />}
      {priority && <Icon name={priority} size="xs" className={styles.glyphDanger} />}
      {entry.tentative && <Icon name="availability-tentative" size="xs" />}
      {entry.completed && <Icon name="circle-check" size="xs" />}
      {entry.missed && <Icon name="triangle-alert" size="xs" className={styles.glyphDanger} />}
      {entry.overdue && <Icon name="triangle-alert" size="xs" className={styles.glyphWarning} />}
      {entry.isRecurring && <Icon name="repeat" size="xs" />}
      {entry.pendingSync && <Icon name="refresh" size="xs" />}
      {entry.failedSave && <Icon name="circle-alert" size="xs" className={styles.glyphDanger} />}
      {entry.managedBy !== undefined &&
        (entry.logo === undefined ? (
          <Icon name="puzzle" size="xs" />
        ) : (
          <img src={entry.logo} alt="" width={12} height={12} />
        ))}
      {entry.isReadOnly && <Icon name="lock" size="xs" />}
    </span>
  );
}

/** Visually hidden ", directory, states" after the visible title and time. */
export function SpokenDetails({
  entry,
  t,
  extra = [],
}: {
  readonly entry: CalendarEntry;
  readonly t: Translate;
  readonly extra?: readonly string[];
}): ReactNode {
  const parts = [...entryDetails(entry, t), ...extra];
  if (parts.length === 0) return null;
  const sep = t('list.separator');
  const text = sep + parts.join(sep);
  return <span className="synqroy-visually-hidden">{text}</span>;
}
