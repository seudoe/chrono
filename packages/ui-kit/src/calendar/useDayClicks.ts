import type { PlainDate } from '@kalends/core';
import { useEffect, useMemo, useRef } from 'react';

/** How long a click waits to see whether a second one follows. */
const DOUBLE_CLICK_MS = 300;

export interface DayClicks {
  /** `detail` is the event's click count; 0 means the keyboard pressed a button. */
  readonly click: (date: PlainDate, detail: number) => void;
  readonly doubleClick: (date: PlainDate) => void;
}

/**
 * A date that does one thing on a click (`onCreate`) and another on a double click (`onOpen`).
 * Without `onCreate`, or from the keyboard, a click opens at once.
 */
export function useDayClicks(
  onCreate: ((date: PlainDate) => void) | undefined,
  onOpen: ((date: PlainDate) => void) | undefined,
): DayClicks {
  const latest = useRef({ onCreate, onOpen });
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    latest.current = { onCreate, onOpen };
  });
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );
  return useMemo(
    () => ({
      click: (date, detail) => {
        window.clearTimeout(timer.current);
        const { onCreate: create, onOpen: open } = latest.current;
        if (create === undefined || detail === 0) open?.(date);
        else if (detail === 1) {
          timer.current = window.setTimeout(() => {
            latest.current.onCreate?.(date);
          }, DOUBLE_CLICK_MS);
        }
      },
      doubleClick: (date) => {
        window.clearTimeout(timer.current);
        // Without something to create, the first click has opened it already.
        if (latest.current.onCreate !== undefined) latest.current.onOpen?.(date);
      },
    }),
    [],
  );
}
