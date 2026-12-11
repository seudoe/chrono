/** Turns what was read into a real item, noting every guess (prompt 10 §6.3). Deterministic. */
import type { ItemTemporal, Priority, Recurrence, SemanticType } from '../model/item.js';
import { Temporal } from '../time/temporal.js';
import type { IanaZone, Instant, PlainDate } from '../time/time.js';
import { addDays, dateInZone, localToInstant, parsePlainDate } from '../time/time.js';
import type { CaptureCandidate, CaptureWeekday } from './candidates.js';
import { guessZone } from './zones.js';

export interface CaptureContext {
  readonly now: Instant;
  readonly zone: IanaZone;
  readonly locale: string;
}

export interface CaptureDraft {
  readonly title: string;
  readonly semanticType: Extract<SemanticType, 'event' | 'deadline' | 'task' | 'reminder'>;
  readonly temporal: ItemTemporal;
  readonly recurrence?: Recurrence;
  readonly location?: string;
  readonly url?: string;
  readonly description?: string;
  readonly priority: Priority;
  readonly availability: 'busy' | 'free';
}

export type Normalized =
  | { readonly ok: true; readonly draft: CaptureDraft; readonly notes: readonly string[] }
  | { readonly ok: false; readonly reason: string };

const DAYS: readonly CaptureWeekday[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];
const PRIORITY = { low: 1, normal: 2, high: 3, critical: 4 } as const;

const toDate = (value: string): PlainDate | undefined => {
  const r = parsePlainDate(value);
  return r.ok ? r.value : undefined;
};

/** `YYYY-MM-DD`, or `MM-DD` as the next such day that is not before `from`. */
function readDate(
  value: string,
  from: PlainDate,
): { date: PlainDate; assumedYear: boolean } | undefined {
  const full = toDate(value);
  if (full !== undefined) return { date: full, assumedYear: false };
  const short = /^(?:--)?(\d{2})-(\d{2})$/.exec(value);
  if (short === null) return undefined;
  const year = Number(from.slice(0, 4));
  // Eight years ahead reaches the next 29 February.
  for (let y = year; y <= year + 8; y++) {
    const date = toDate(`${String(y)}-${short[1] ?? ''}-${short[2] ?? ''}`);
    if (date !== undefined && date >= from) return { date, assumedYear: true };
  }
  return undefined;
}

const nextWeekday = (day: CaptureWeekday, from: PlainDate): PlainDate => {
  const today = Temporal.PlainDate.from(from).dayOfWeek;
  return addDays(from, (DAYS.indexOf(day) + 1 - today + 7) % 7);
};

const readTime = (value: string | undefined): string | undefined => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value ?? '');
  if (m === null || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
  return `${(m[1] ?? '').padStart(2, '0')}:${m[2] ?? ''}`;
};

const at = (date: PlainDate, time: string, zone: IanaZone): Instant | undefined => {
  const r = localToInstant(`${date}T${time}`, zone);
  return r.ok ? r.value.instant : undefined;
};

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as const;
const ADVERB = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' } as const;

/** Common phrases only; `undefined` for anything else. */
export function parseRepeatText(written: string): string | undefined {
  const s = written
    .toLowerCase()
    .replace(/[.,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    // The time and first date are read separately. An end ("until") is not, so it stays.
    .replace(/ (?:at|from|starting|beginning) (?!.*\b(?:until|till)\b).*$/, '');
  if (s === 'annually') return 'FREQ=YEARLY';
  if (s === 'fortnightly') return 'FREQ=WEEKLY;INTERVAL=2';
  if (s in ADVERB) return `FREQ=${ADVERB[s as keyof typeof ADVERB]}`;
  if (s === 'every weekday' || s === 'on weekdays') return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
  const every = /^every (?:(other|\d{1,2}) )?(day|week|month|year)s?$/.exec(s);
  if (every !== null) {
    const unit = FREQ[every[2] as keyof typeof FREQ];
    const n = every[1] === 'other' ? 2 : Number(every[1] ?? 1);
    return n <= 1 ? `FREQ=${unit}` : `FREQ=${unit};INTERVAL=${String(n)}`;
  }
  const days = /^(?:every |on )?(.+?)$/.exec(s)?.[1]?.split(/ and | & |, ?|\/ ?/) ?? [];
  const codes = days.map((d) => DAYS.findIndex((x) => d === `${x}s` || d === x));
  const plural = days.every((d) => d.endsWith('s'));
  if (codes.length === 0 || codes.includes(-1)) return undefined;
  // "Tuesday" alone is a date, not a repetition.
  if (!s.startsWith('every ') && !plural) return undefined;
  return `FREQ=WEEKLY;BYDAY=${codes.map((i) => BYDAY[i]).join(',')}`;
}

export function normalizeCandidate(c: CaptureCandidate, context: CaptureContext): Normalized {
  const notes: string[] = [...c.ambiguities];
  const zoned = guessZone(c.when.zoneText, context.zone, context.locale);
  const startTime = readTime(c.when.startTime);
  const endTime = readTime(c.when.endTime);
  if (startTime !== undefined && zoned.note !== undefined) notes.push(zoned.note);
  if (c.when.startTime !== undefined && startTime === undefined) {
    notes.push(`The time "${c.when.startTime}" could not be read`);
  }
  const today = dateInZone(context.now, zoned.zone);

  let date: PlainDate | undefined;
  if (c.when.date !== undefined) {
    const read = readDate(c.when.date, today);
    if (read === undefined) return { ok: false, reason: `"${c.when.date}" is not a date.` };
    date = read.date;
    if (read.assumedYear) notes.push(`Year assumed: ${date.slice(0, 4)}`);
    if (!read.assumedYear && date < today) notes.push('This date is in the past');
  } else if (c.when.weekday !== undefined) {
    date = nextWeekday(c.when.weekday, today);
    notes.push(`No date given: the next ${c.when.weekday} was used`);
  }
  if (date === undefined) return { ok: false, reason: 'No date was found.' };

  let endDate = date;
  if (c.when.endDate !== undefined) {
    const read = readDate(c.when.endDate, date);
    if (read === undefined || read.date < date) {
      notes.push('The end date could not be read');
    } else endDate = read.date;
  }

  const kind = c.semanticType;
  let temporal: ItemTemporal | undefined;
  const moment = (day: PlainDate, time: string): ItemTemporal | undefined => {
    const instant = at(day, time, zoned.zone);
    return instant === undefined ? undefined : { shape: 'moment', at: instant, zone: zoned.zone };
  };

  if (kind === 'reminder') {
    if (startTime === undefined) notes.push('Time not given: set to 09:00');
    temporal = moment(date, startTime ?? '09:00');
  } else if (kind === 'deadline') {
    // The time a deadline names is when it closes, wherever the model put it.
    const due = endTime ?? startTime;
    if (due === undefined) notes.push('Time not given: set to the end of the day');
    temporal = moment(endDate, due ?? '23:59');
  } else if (startTime === undefined) {
    temporal = {
      shape: 'calendar_period',
      startDate: date,
      endDate: addDays(endDate, 1),
      granularity: 'day',
    };
  } else {
    const start = at(date, startTime, zoned.zone);
    let end = endTime === undefined ? undefined : at(endDate, endTime, zoned.zone);
    if (start !== undefined && end !== undefined && end <= start) {
      end = at(addDays(endDate, 1), endTime ?? startTime, zoned.zone);
      notes.push('It ends after midnight');
    }
    if (start !== undefined && end === undefined) {
      if (kind === 'task') temporal = moment(date, startTime);
      else {
        end = Temporal.Instant.from(start)
          .add({ hours: 1 })
          .toString({ smallestUnit: 'second' }) as Instant;
        notes.push('End not given: one hour was assumed');
      }
    }
    if (start !== undefined && end !== undefined) {
      temporal = {
        shape: 'interval',
        start,
        startZone: zoned.zone,
        end,
        endZone: zoned.zone,
      };
    }
  }
  if (temporal === undefined) return { ok: false, reason: 'The date or time could not be read.' };

  let recurrence: Recurrence | undefined;
  if (c.recurrenceText !== undefined) {
    const rrule = parseRepeatText(c.recurrenceText);
    if (rrule === undefined) notes.push(`Not set to repeat: "${c.recurrenceText}"`);
    else recurrence = { kind: 'rule', rrule };
  }

  return {
    ok: true,
    notes: [...new Set(notes)],
    draft: {
      title: c.title,
      semanticType: kind,
      temporal,
      priority: c.priorityHint === undefined ? 2 : PRIORITY[c.priorityHint],
      availability: kind === 'event' ? 'busy' : 'free',
      ...(recurrence === undefined ? {} : { recurrence }),
      ...(c.location === undefined ? {} : { location: c.location }),
      ...(c.url !== undefined && /^https?:\/\/\S+$/i.test(c.url) ? { url: c.url } : {}),
      ...(c.description === undefined ? {} : { description: c.description }),
    },
  };
}
