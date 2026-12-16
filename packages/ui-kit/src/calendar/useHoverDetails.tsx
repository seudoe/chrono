import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n/I18nProvider.js';
import styles from './calendar.module.css';
import { entryDetails, entryTitle, formatEntryTime } from './format.js';
import type { CalendarEntry } from './model.js';
import { useCalendarSettings } from './settings.js';

/** Long enough that sweeping the mouse across a week opens nothing, short enough to feel direct. */
export const HOVER_DETAILS_DELAY_MS = 600;

const GAP = 6;

function HoverCard({
  entry,
  anchor,
}: {
  readonly entry: CalendarEntry;
  readonly anchor: Element;
}): ReactNode {
  const { t, locale } = useI18n();
  const settings = useCalendarSettings();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = ref.current;
    if (card === null) return;
    const at = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = card;
    // Beside the entry where there is room, otherwise on its other side; always on screen.
    const right = at.right + GAP;
    const x = right + width <= window.innerWidth - GAP ? right : at.left - width - GAP;
    const y = Math.min(at.top, window.innerHeight - height - GAP);
    card.style.left = `${String(Math.max(GAP, x))}px`;
    card.style.top = `${String(Math.max(GAP, y))}px`;
  });
  const time = formatEntryTime(
    entry,
    { locale, zone: settings.zone, hourCycle: settings.hourCycle },
    t,
  );
  const details = entryDetails(entry, t);
  // Hidden from screen readers: the entry's own name already says all of this.
  return createPortal(
    <div ref={ref} className={styles.hoverCard} data-hover-details aria-hidden>
      <strong className={styles.hoverTitle}>{entryTitle(entry, t)}</strong>
      <span>{time}</span>
      {details.map((line) => (
        <span key={line} className={styles.hoverLine}>
          {line}
        </span>
      ))}
    </div>,
    document.body,
  );
}

export interface HoverDetails {
  readonly handlers: {
    readonly onPointerEnter: (e: PointerEvent) => void;
    readonly onPointerLeave: () => void;
    readonly onPointerDownCapture: () => void;
  };
  readonly card: ReactNode;
}

/** Shows an entry's details after the mouse has rested on it. Touch and drags never open it. */
export function useHoverDetails(entry: CalendarEntry): HoverDetails {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setAnchor(null);
  }, []);
  const onPointerEnter = useCallback((e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.buttons !== 0) return;
    const target = e.currentTarget;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (target.isConnected) setAnchor(target);
    }, HOVER_DETAILS_DELAY_MS);
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (anchor === null) return;
    // The entry moves from under the card on a scroll, and a key usually means something else.
    window.addEventListener('scroll', hide, true);
    window.addEventListener('keydown', hide, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('keydown', hide, true);
    };
  }, [anchor, hide]);
  return {
    handlers: { onPointerEnter, onPointerLeave: hide, onPointerDownCapture: hide },
    card: anchor === null ? null : <HoverCard entry={entry} anchor={anchor} />,
  };
}
