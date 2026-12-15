import type { PlainDate } from '@kalends/core';
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { dateGridTarget, logicalArrow } from './views.js';

export interface DateFocus {
  readonly focused: PlainDate;
  readonly setFocused: (date: PlainDate) => void;
  readonly onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Roving date focus for the mini calendar and year view: APG date-grid keys move `focused`
 * (`onMove` lets the owner page to another month or year first), Enter/Space activate, and the
 * cell with `data-date` takes DOM focus after a keyboard move.
 */
export function useDateFocus(
  container: RefObject<HTMLElement | null>,
  initial: PlainDate,
  weekStart: number,
  onActivate: (date: PlainDate) => void,
  onMove?: (date: PlainDate) => void,
): DateFocus {
  const [focused, setFocused] = useState(initial);
  const [request, setRequest] = useState(0);
  const handled = useRef(0);
  useLayoutEffect(() => {
    if (request === handled.current) return;
    handled.current = request;
    container.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }, [request, focused, container]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const date = (e.target as HTMLElement).dataset.date as PlainDate | undefined;
    if (date === undefined) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onActivate(date);
      return;
    }
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = dateGridTarget(date, logicalArrow(e.key, rtl), e.shiftKey, weekStart);
    if (next === undefined) return;
    e.preventDefault();
    onMove?.(next);
    setFocused(next);
    setRequest((n) => n + 1);
  };
  return { focused, setFocused, onKeyDown };
}
