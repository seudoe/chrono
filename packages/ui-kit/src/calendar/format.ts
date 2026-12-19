import type { IanaZone, PlainDate } from '@synqroy/core';
import type { Translate } from '../i18n/translator.js';
import { plusDays } from './dates.js';
import type { CalendarEntry } from './model.js';

export interface FormatContext {
  readonly locale: string;
  readonly zone: IanaZone;
  readonly hourCycle?: 'h12' | 'h23' | undefined;
}

const cache = new Map<string, Intl.DateTimeFormat>();

/** A cached `Intl.DateTimeFormat` (they are expensive to create). */
export function dateFormat(
  ctx: FormatContext,
  options: Intl.DateTimeFormatOptions,
  zone: string = ctx.zone,
): Intl.DateTimeFormat {
  const key = `${ctx.locale}|${zone}|${ctx.hourCycle ?? ''}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    const hasTime = options.hour !== undefined;
    f = new Intl.DateTimeFormat(ctx.locale, {
      ...options,
      timeZone: zone,
      ...(hasTime && ctx.hourCycle !== undefined && { hourCycle: ctx.hourCycle }),
    });
    cache.set(key, f);
  }
  return f;
}

const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const DAY_TIME: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
};
const DATE: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };

/** Midnight UTC of a plain date, for formatting dates with `timeZone: 'UTC'`. */
export const plainDateToUtc = (date: PlainDate): Date => new Date(`${date}T00:00:00Z`);

export function formatTime(ms: number, ctx: FormatContext): string {
  return dateFormat(ctx, TIME).format(ms);
}

/**
 * The key time of an entry in the viewer's zone (UI guide §25.3): "16:00", "4:00 – 5:00 PM",
 * "Mon 9 Mar, 22:00 – Tue 10 Mar, 02:00", "All day" or "Mon 9 – Wed 11 Mar".
 */
export function formatEntryTime(entry: CalendarEntry, ctx: FormatContext, t: Translate): string {
  // Views format the same entries on every render (focus moves, resizes): cache per entry
  // object, keyed by everything that changes the text.
  const key = `${ctx.locale}|${ctx.zone}|${ctx.hourCycle ?? ''}|${String(entry.startMs)}|${String(entry.endMs)}|${entry.startDate}|${entry.endDate}|${entry.kind}`;
  const cached = timeCache.get(entry);
  if (cached?.key === key) return cached.text;
  const text = formatEntryTimeUncached(entry, ctx, t);
  timeCache.set(entry, { key, text });
  return text;
}

const timeCache = new WeakMap<CalendarEntry, { readonly key: string; readonly text: string }>();

function formatEntryTimeUncached(entry: CalendarEntry, ctx: FormatContext, t: Translate): string {
  if (entry.kind === 'allDay') {
    const last = plusDays(entry.endDate, -1);
    if (last <= entry.startDate) return t('calendar.allDay');
    return dateFormat(ctx, DATE, 'UTC').formatRange(
      plainDateToUtc(entry.startDate),
      plainDateToUtc(last),
    );
  }
  if (entry.endMs <= entry.startMs) return formatTime(entry.startMs, ctx);
  const sameDay = entry.endDate <= plusDays(entry.startDate, 1);
  return dateFormat(ctx, sameDay ? TIME : DAY_TIME).formatRange(entry.startMs, entry.endMs);
}

/**
 * Spoken details after the title and time: directory, type (when not a plain event), priority
 * and every state, as words (cues are never colour-only). A private busy block has none.
 */
export function entryDetails(entry: CalendarEntry, t: Translate): string[] {
  if (entry.isPrivate) return [];
  const parts: string[] = [];
  if (entry.directory !== undefined) parts.push(entry.directory);
  if (entry.type !== 'event') parts.push(t(`type.${entry.type}`));
  if (entry.priority === 4) parts.push(t('priority.4'));
  else if (entry.priority === 3) parts.push(t('priority.3'));
  if (entry.tentative) parts.push(t('state.tentative'));
  if (entry.cancelled) parts.push(t('state.cancelled'));
  if (entry.completed) parts.push(t('state.completed'));
  if (entry.missed) parts.push(t('state.missed'));
  if (entry.overdue) parts.push(t('state.overdue'));
  if (entry.isRecurring) parts.push(t('calendar.recurring'));
  if (entry.pendingSync) parts.push(t('state.pendingSync'));
  if (entry.failedSave) parts.push(t('state.failedSave'));
  if (entry.managedBy !== undefined) parts.push(t('state.managedBy', { name: entry.managedBy }));
  if (entry.isReadOnly) parts.push(t('state.readOnly'));
  return parts;
}

/** The title to show: "Busy" for a private block of someone else's item. */
export const entryTitle = (entry: CalendarEntry, t: Translate): string =>
  entry.isPrivate ? t('calendar.busy') : entry.title;
