/** Times as the model writes and reads them: always in the user's zone. */
import {
  Temporal,
  addDays,
  dateInZone,
  localToInstant,
  parsePlainDate,
  toZoned,
  type IanaZone,
  type Instant,
  type ItemTemporal,
  type PlainDate,
} from '@synqroy/core';

export type When =
  | { readonly kind: 'date'; readonly date: PlainDate }
  | { readonly kind: 'time'; readonly instant: Instant };

/** `YYYY-MM-DD`, a local `YYYY-MM-DDTHH:mm`, or either with an offset. */
export function parseWhen(text: string, zone: IanaZone): When | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = parsePlainDate(text);
    return date.ok ? { kind: 'date', date: date.value } : undefined;
  }
  if (/(Z|[+-]\d{2}:\d{2})$/.test(text)) {
    try {
      const at = Temporal.Instant.from(text).toString({ smallestUnit: 'second' });
      return { kind: 'time', instant: at as Instant };
    } catch {
      return undefined;
    }
  }
  const local = localToInstant(text.replace(' ', 'T'), zone);
  return local.ok ? { kind: 'time', instant: local.value.instant } : undefined;
}

/** `2026-12-15T14:00+05:30` */
export function isoLocal(instant: Instant, zone: IanaZone): string {
  const z = toZoned(instant, zone);
  return `${z.toPlainDateTime().toString({ smallestUnit: 'minute' })}${z.offset}`;
}

export function timeFields(t: ItemTemporal, zone: IanaZone): Record<string, string> {
  if (t.shape === 'moment') return { at: isoLocal(t.at, zone) };
  if (t.shape === 'interval') {
    return { start: isoLocal(t.start, zone), end: isoLocal(t.end, zone) };
  }
  const last = addDays(t.endDate, -1);
  return last === t.startDate ? { date: t.startDate } : { date: t.startDate, until: last };
}

/** For people: `15 Dec 2026, 14:00–15:00`. */
export function whenText(t: ItemTemporal, zone: IanaZone): string {
  const day = (d: string): string =>
    new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${d}T00:00:00Z`));
  const clock = (i: Instant): string =>
    toZoned(i, zone).toPlainTime().toString({ smallestUnit: 'minute' });
  if (t.shape === 'moment') return `${day(dateInZone(t.at, zone))}, ${clock(t.at)}`;
  if (t.shape === 'interval') {
    const from = dateInZone(t.start, zone);
    const to = dateInZone(t.end, zone);
    return `${day(from)}, ${clock(t.start)}–${from === to ? '' : `${day(to)}, `}${clock(t.end)}`;
  }
  const last = addDays(t.endDate, -1);
  return last === t.startDate ? day(t.startDate) : `${day(t.startDate)} – ${day(last)}`;
}
