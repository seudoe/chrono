import type { PlainDate } from '@synqroy/core';
import { dayOfRow } from './rowOrder.js';

/** The event a link asked for (`?event=<id>`), or null. */
export function eventParam(search: string): string | null {
  const id = new URLSearchParams(search).get('event');
  return id === null || id === '' || id.length > 200 ? null : id;
}

/**
 * Where to look for an event once its row has arrived: `found` is false until the list has it
 * (the web app may still be pulling), and `day` is the day the person sees it on, if it has one.
 */
export function eventFocus(
  rows: readonly { id: string; startMs: number | null; startDate: string | null }[],
  id: string,
  zone: string,
): { found: false } | { found: true; day: PlainDate | undefined } {
  const row = rows.find((r) => r.id === id);
  return row === undefined ? { found: false } : { found: true, day: dayOfRow(row, zone) };
}
