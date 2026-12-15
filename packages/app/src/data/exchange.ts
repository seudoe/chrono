/** Kalends JSON documents and iCalendar (RFC 5545) export. Pure functions; no database access. */
import type { Directory, Item } from '@kalends/core';

export const EXCHANGE_FORMAT = 'kalends-export';
export const EXCHANGE_VERSION = 1;

export interface ExchangeDoc {
  readonly format: typeof EXCHANGE_FORMAT;
  readonly version: number;
  readonly exportedAt: string;
  readonly directories: readonly Directory[];
  readonly items: readonly Item[];
}

export function buildDoc(
  directories: readonly Directory[],
  items: readonly Item[],
  exportedAt: string,
): ExchangeDoc {
  return { format: EXCHANGE_FORMAT, version: EXCHANGE_VERSION, exportedAt, directories, items };
}

/** Parses and shape-checks a document; item and directory contents are validated on import. */
export function parseDoc(text: string): ExchangeDoc | { readonly error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'The file is not valid JSON.' };
  }
  if (typeof raw !== 'object' || raw === null)
    return { error: 'The file is not a Kalends export.' };
  const o = raw as Record<string, unknown>;
  if (o.format !== EXCHANGE_FORMAT) return { error: 'The file is not a Kalends export.' };
  if (typeof o.version !== 'number' || o.version > EXCHANGE_VERSION)
    return { error: 'The file was made by a newer version of Kalends.' };
  if (!Array.isArray(o.directories) || !Array.isArray(o.items))
    return { error: 'The export is missing its directories or items.' };
  return {
    format: EXCHANGE_FORMAT,
    version: o.version,
    exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '',
    directories: o.directories as Directory[],
    items: o.items as Item[],
  };
}

// ---- iCalendar ---------------------------------------------------------------------------------

/** Escapes TEXT values (RFC 5545 §3.3.11). */
export function icsText(s: string): string {
  return s
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets, continuing with a space (RFC 5545 §3.1). */
export function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit) {
      out.push(cur);
      cur = '';
      bytes = 0;
      limit = 74; // the leading space counts
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const utc = (iso: string): string => iso.replace(/[-:]/g, '').replace(/\.\d+/, '');
const day = (d: string): string => d.replace(/-/g, '');

function dateTime(name: string, at: string, zone: string): string {
  return zone === 'UTC' || zone === ''
    ? `${name}:${utc(at)}`
    : `${name};TZID=${zone}:${localStamp(at, zone)}`;
}

/** Wall-clock `YYYYMMDDTHHMMSS` of an instant in `zone`. */
function localStamp(at: string, zone: string): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const g = (t: string): string => p.find((x) => x.type === t)?.value ?? '00';
  return `${g('year')}${g('month')}${g('day')}T${g('hour')}${g('minute')}${g('second')}`;
}

const STATUS: Record<string, string> = {
  planned: 'CONFIRMED',
  in_progress: 'CONFIRMED',
  awaiting_update: 'TENTATIVE',
  completed: 'CONFIRMED',
  cancelled: 'CANCELLED',
};

export function itemToVevent(item: Item, stamp: string): string[] {
  const t = item.temporal;
  const lines = ['BEGIN:VEVENT', `UID:${item.id}@kalends`, `DTSTAMP:${utc(stamp)}`];
  if (t.shape === 'moment') {
    lines.push(dateTime('DTSTART', t.at, t.zone));
  } else if (t.shape === 'interval') {
    lines.push(dateTime('DTSTART', t.start, t.startZone), dateTime('DTEND', t.end, t.endZone));
  } else {
    lines.push(`DTSTART;VALUE=DATE:${day(t.startDate)}`, `DTEND;VALUE=DATE:${day(t.endDate)}`);
  }
  lines.push(`SUMMARY:${icsText(item.title)}`);
  if (item.description !== undefined && item.description !== '')
    lines.push(`DESCRIPTION:${icsText(item.description)}`);
  if (item.location !== undefined && item.location !== '')
    lines.push(`LOCATION:${icsText(item.location)}`);
  if (item.tags.length > 0) lines.push(`CATEGORIES:${item.tags.map(icsText).join(',')}`);
  const status = STATUS[item.status];
  if (status !== undefined) lines.push(`STATUS:${status}`);
  lines.push(
    `TRANSP:${item.availability === 'free' || item.availability === 'tentative' ? 'TRANSPARENT' : 'OPAQUE'}`,
  );
  if (item.recurrence?.kind === 'rule') lines.push(`RRULE:${item.recurrence.rrule}`);
  lines.push('END:VEVENT');
  return lines;
}

export function toIcs(items: readonly Item[], stamp: string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kalends//Desktop//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const it of items) lines.push(...itemToVevent(it, stamp));
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
