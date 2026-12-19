/**
 * The simple recurrence editor's model (prompt 03 §7.3). A {@link RecurrenceDraft} is what the
 * form edits; it converts to and from core's `Recurrence`. Rules the form cannot show exactly
 * (BYSETPOS, several months, RDATEs, …) give `null` from {@link draftFromRecurrence}, and the
 * editor falls back to raw RRULE text: it never silently rewrites a rule it does not understand.
 * Pure, so the editor, the summaries and the tests share one implementation.
 */
import {
  Temporal,
  WEEKDAYS,
  addDays,
  dateInZone,
  dayOfWeek,
  exactDurationFromMs,
  exactDurationMs,
  instantFromEpochMs,
  instantToEpochMs,
  limits,
  parseRRule,
  serializeRRule,
  startOfDay,
  weekdayIndex,
  type ByDay,
  type IanaZone,
  type Instant,
  type PlainDate,
  type RRule,
  type Recurrence,
  type Weekday,
} from '@synqroy/core';
import type { Translator } from '../i18n/translator.js';

export const REPEAT_UNITS = ['minutes', 'hours', 'days', 'weeks', 'months', 'years'] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];

export type MonthlyMode = 'monthday' | 'weekday' | 'lastWeekday';
export type SkipMode = 'omit' | 'backward' | 'forward';
export type EndMode = 'never' | 'until' | 'count';

export interface RecurrenceDraft {
  readonly unit: RepeatUnit;
  readonly interval: number;
  /** Weekly only; empty means "the anchor's weekday". */
  readonly weekdays: readonly Weekday[];
  readonly monthly: MonthlyMode;
  readonly skip: SkipMode;
  readonly end: EndMode;
  readonly count: number;
  readonly until: PlainDate | null;
}

/** The item's start the rule hangs off: its local date, zone and whether it is all-day. */
export interface Anchor {
  readonly date: PlainDate;
  readonly zone: IanaZone;
  readonly allDay: boolean;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const WORKWEEK: readonly Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR'];

/** The anchor's weekday as an RFC code. */
export function anchorWeekday(anchor: Anchor): Weekday {
  return WEEKDAYS[dayOfWeek(anchor.date) - 1] ?? 'MO';
}

function dayOfMonth(date: PlainDate): number {
  return Temporal.PlainDate.from(date).day;
}

/** Which "nth weekday" the anchor is (1..5). */
function nthWeekday(date: PlainDate): number {
  return Math.ceil(dayOfMonth(date) / 7);
}

/** Monthly modes that describe the anchor: "4th Monday" exists only up to 4, "last" only in the last week. */
export function monthlyModes(anchor: Anchor): readonly MonthlyMode[] {
  const d = Temporal.PlainDate.from(anchor.date);
  const modes: MonthlyMode[] = ['monthday'];
  if (nthWeekday(anchor.date) <= 4) modes.push('weekday');
  if (d.day + 7 > d.daysInMonth) modes.push('lastWeekday');
  return modes;
}

/** SKIP matters only when the anchor's day is missing from some months (29–31, Feb 29). */
export function skipApplies(draft: RecurrenceDraft, anchor: Anchor): boolean {
  const day = dayOfMonth(anchor.date);
  if (draft.unit === 'months') return draft.monthly === 'monthday' && day > 28;
  if (draft.unit === 'years') return day === 29 && Temporal.PlainDate.from(anchor.date).month === 2;
  return false;
}

/** Smallest interval the unit allows (interval recurrences have a floor, prompt 02 §5.3). */
export function minInterval(unit: RepeatUnit): number {
  if (unit === 'minutes') return Math.ceil(limits.minIntervalRecurrenceMs / MINUTE_MS);
  return 1;
}

export function defaultDraft(anchor: Anchor): RecurrenceDraft {
  return {
    unit: 'weeks',
    interval: 1,
    weekdays: [anchorWeekday(anchor)],
    monthly: 'monthday',
    skip: 'omit',
    end: 'never',
    count: 10,
    until: null,
  };
}

function sortWeekdays(days: readonly Weekday[]): Weekday[] {
  return [...new Set(days)].sort((a, b) => weekdayIndex(a) - weekdayIndex(b));
}

/** The last instant of `date` in `zone` (inclusive "until" for timed items). */
function endOfDate(date: PlainDate, zone: IanaZone): Instant {
  return instantFromEpochMs(instantToEpochMs(startOfDay(addDays(date, 1), zone)) - 1);
}

/**
 * The draft for `rec`, or `null` when the simple form cannot represent it exactly (the editor
 * then shows the raw RRULE). `undefined` (no recurrence) gives the default draft.
 */
export function draftFromRecurrence(
  rec: Recurrence | undefined,
  anchor: Anchor,
): RecurrenceDraft | null {
  const base = defaultDraft(anchor);
  if (rec === undefined) return base;

  if (rec.kind === 'interval') {
    const ms = exactDurationMs(rec.every);
    const unit: RepeatUnit | null =
      ms % HOUR_MS === 0 ? 'hours' : ms % MINUTE_MS === 0 ? 'minutes' : null;
    if (unit === null || ms <= 0) return null;
    return {
      ...base,
      unit,
      interval: ms / (unit === 'hours' ? HOUR_MS : MINUTE_MS),
      ...(rec.count !== undefined
        ? { end: 'count', count: rec.count }
        : rec.until !== undefined
          ? { end: 'until', until: dateInZone(rec.until, anchor.zone) }
          : {}),
    };
  }

  if (rec.rdates !== undefined && rec.rdates.length > 0) return null;
  const parsed = parseRRule(rec.rrule);
  if (!parsed.ok) return null;
  const r = parsed.value;
  if (
    r.byMonth ||
    r.byWeekNo ||
    r.byYearDay ||
    r.byHour ||
    r.byMinute ||
    r.bySetPos ||
    r.wkst !== 'MO'
  ) {
    return null;
  }

  let draft: RecurrenceDraft = { ...base, interval: r.interval, skip: rec.skip ?? 'omit' };
  switch (r.freq) {
    case 'DAILY':
      if (r.byDay || r.byMonthDay) return null;
      draft = { ...draft, unit: 'days' };
      break;
    case 'WEEKLY': {
      if (r.byMonthDay) return null;
      if (r.byDay?.some((d) => d.ordinal !== undefined)) return null;
      const days = r.byDay ? r.byDay.map((d) => d.weekday) : [anchorWeekday(anchor)];
      draft = { ...draft, unit: 'weeks', weekdays: sortWeekdays(days) };
      break;
    }
    case 'MONTHLY': {
      const monthly = monthlyModeOf(r, anchor);
      if (monthly === null) return null;
      draft = { ...draft, unit: 'months', monthly };
      break;
    }
    case 'YEARLY':
      if (r.byDay || r.byMonthDay) return null;
      draft = { ...draft, unit: 'years' };
      break;
    case 'HOURLY':
    case 'MINUTELY':
      return null;
  }

  if (r.count !== undefined) return { ...draft, end: 'count', count: r.count };
  if (r.until !== undefined) {
    const until = r.until.type === 'date' ? r.until.value : dateInZone(r.until.value, anchor.zone);
    return { ...draft, end: 'until', until };
  }
  return draft;
}

function monthlyModeOf(r: RRule, anchor: Anchor): MonthlyMode | null {
  if (r.byMonthDay && r.byDay) return null;
  if (!r.byDay) {
    if (!r.byMonthDay) return 'monthday';
    const [day] = r.byMonthDay;
    return r.byMonthDay.length === 1 && day === dayOfMonth(anchor.date) ? 'monthday' : null;
  }
  const [only] = r.byDay;
  if (r.byDay.length !== 1 || only?.weekday !== anchorWeekday(anchor)) {
    return null;
  }
  const modes = monthlyModes(anchor);
  if (only.ordinal === -1 && modes.includes('lastWeekday')) return 'lastWeekday';
  if (only.ordinal === nthWeekday(anchor.date) && modes.includes('weekday')) return 'weekday';
  return null;
}

/** The `Recurrence` for a draft. Weekly on just the anchor's weekday omits BYDAY (canonical). */
export function recurrenceFromDraft(draft: RecurrenceDraft, anchor: Anchor): Recurrence {
  const until = draft.end === 'until' ? draft.until : null;
  const count = draft.end === 'count' ? Math.max(1, Math.trunc(draft.count)) : null;
  const interval = Math.max(minInterval(draft.unit), Math.trunc(draft.interval));

  if (draft.unit === 'minutes' || draft.unit === 'hours') {
    const every = exactDurationFromMs(interval * (draft.unit === 'hours' ? HOUR_MS : MINUTE_MS));
    return {
      kind: 'interval',
      every,
      ...(count !== null ? { count } : {}),
      ...(until !== null ? { until: endOfDate(until, anchor.zone) } : {}),
    };
  }

  const freq = ({ days: 'DAILY', weeks: 'WEEKLY', months: 'MONTHLY', years: 'YEARLY' } as const)[
    draft.unit
  ];
  let byDay: ByDay[] | undefined;
  if (draft.unit === 'weeks') {
    const days = sortWeekdays(draft.weekdays);
    const own = anchorWeekday(anchor);
    if (days.length > 0 && !(days.length === 1 && days[0] === own)) {
      byDay = days.map((weekday) => ({ weekday }));
    }
  } else if (draft.unit === 'months' && draft.monthly !== 'monthday') {
    const modes = monthlyModes(anchor);
    const mode = modes.includes(draft.monthly) ? draft.monthly : 'monthday';
    if (mode !== 'monthday') {
      const ordinal = mode === 'lastWeekday' ? -1 : nthWeekday(anchor.date);
      byDay = [{ weekday: anchorWeekday(anchor), ordinal }];
    }
  }

  const rule: RRule = {
    freq,
    interval,
    wkst: 'MO',
    ...(byDay ? { byDay } : {}),
    ...(count !== null ? { count } : {}),
    ...(until !== null
      ? {
          until: anchor.allDay
            ? { type: 'date' as const, value: until }
            : { type: 'instant' as const, value: endOfDate(until, anchor.zone) },
        }
      : {}),
  };
  const skip = skipApplies(draft, anchor) && draft.skip !== 'omit' ? draft.skip : null;
  return { kind: 'rule', rrule: serializeRRule(rule), ...(skip !== null ? { skip } : {}) };
}

// ---- Presets ---------------------------------------------------------------------------------

export const PRESETS = [
  'none',
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'yearly',
  'custom',
] as const;
export type Preset = (typeof PRESETS)[number];

/** The recurrence a preset stands for; `null` for "none" and "custom". */
export function recurrenceForPreset(preset: Preset, anchor: Anchor): Recurrence | null {
  const base = defaultDraft(anchor);
  switch (preset) {
    case 'daily':
      return recurrenceFromDraft({ ...base, unit: 'days' }, anchor);
    case 'weekdays':
      return recurrenceFromDraft({ ...base, unit: 'weeks', weekdays: WORKWEEK }, anchor);
    case 'weekly':
      return recurrenceFromDraft(base, anchor);
    case 'monthly':
      return recurrenceFromDraft({ ...base, unit: 'months' }, anchor);
    case 'yearly':
      return recurrenceFromDraft({ ...base, unit: 'years' }, anchor);
    case 'none':
    case 'custom':
      return null;
  }
}

/** A comparable form: editable rules go through the draft model, so `BYDAY=MO` on a Monday equals plain weekly. */
function canonicalKey(input: Recurrence, anchor: Anchor): string | null {
  const draft = draftFromRecurrence(input, anchor);
  const rec = draft === null ? input : recurrenceFromDraft(draft, anchor);
  if (rec.kind === 'interval')
    return `interval:${String(rec.every)}:${String(rec.count ?? '')}:${rec.until ?? ''}`;
  if (rec.rdates !== undefined && rec.rdates.length > 0) return null;
  const parsed = parseRRule(rec.rrule, { allowSubDaily: true });
  if (!parsed.ok) return null;
  return `rule:${serializeRRule(parsed.value)}:${rec.skip ?? 'omit'}`;
}

/** Which preset `rec` is exactly, else "custom" ("none" when there is no recurrence). */
export function presetOf(rec: Recurrence | undefined, anchor: Anchor): Preset {
  if (rec === undefined) return 'none';
  const key = canonicalKey(rec, anchor);
  if (key === null) return 'custom';
  for (const preset of PRESETS) {
    const candidate = recurrenceForPreset(preset, anchor);
    if (candidate !== null && canonicalKey(candidate, anchor) === key) return preset;
  }
  return 'custom';
}

// ---- Human-readable text --------------------------------------------------------------------

function utcDate(date: PlainDate): Date {
  const d = Temporal.PlainDate.from(date);
  return new Date(Date.UTC(d.year, d.month - 1, d.day));
}

/** Localised weekday name; 2024-01-01 was a Monday. */
export function weekdayName(
  weekday: Weekday,
  locale: string,
  width: 'long' | 'short' = 'long',
): string {
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, weekdayIndex(weekday))),
  );
}

export function monthDayText(date: PlainDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(
    utcDate(date),
  );
}

export function dateText(date: PlainDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    utcDate(date),
  );
}

/** "first" … "fourth" / "last" for the anchor in `mode`. */
export function ordinalText(mode: MonthlyMode, anchor: Anchor, i18n: Translator): string {
  const n = mode === 'lastWeekday' ? 'last' : String(nthWeekday(anchor.date));
  return i18n.t('recurrence.ordinal', { n });
}

export function presetLabel(preset: Preset, anchor: Anchor, i18n: Translator): string {
  const { locale, t } = i18n;
  switch (preset) {
    case 'weekly':
      return t('recurrence.preset.weekly', { weekday: weekdayName(anchorWeekday(anchor), locale) });
    case 'monthly':
      return t('recurrence.preset.monthly', { day: dayOfMonth(anchor.date) });
    case 'yearly':
      return t('recurrence.preset.yearly', { date: monthDayText(anchor.date, locale) });
    case 'none':
    case 'custom':
    case 'daily':
    case 'weekdays':
      return t(`recurrence.preset.${preset}`);
  }
}

function describeDraft(draft: RecurrenceDraft, anchor: Anchor, i18n: Translator): string {
  const { locale, t } = i18n;
  const n = draft.interval;
  switch (draft.unit) {
    case 'minutes':
    case 'hours':
    case 'days':
      return t(`recurrence.summary.${draft.unit}`, { n });
    case 'weeks': {
      const days = sortWeekdays(
        draft.weekdays.length > 0 ? draft.weekdays : [anchorWeekday(anchor)],
      );
      if (n === 1 && days.join() === WORKWEEK.join()) return t('recurrence.summary.weekdays');
      const list = new Intl.ListFormat(locale, { type: 'conjunction', style: 'long' }).format(
        days.map((d) => weekdayName(d, locale)),
      );
      return t('recurrence.summary.weeks', { n, days: list });
    }
    case 'months':
      if (draft.monthly === 'monthday') {
        return t('recurrence.summary.monthDay', { n, day: dayOfMonth(anchor.date) });
      }
      return t('recurrence.summary.monthWeekday', {
        n,
        ordinal: ordinalText(draft.monthly, anchor, i18n),
        weekday: weekdayName(anchorWeekday(anchor), locale),
      });
    case 'years':
      return t('recurrence.summary.years', { n, date: monthDayText(anchor.date, locale) });
  }
}

/** One-line summary ("Every 2 weeks on Monday and Friday, 10 times"); "Custom rule" when the form can't show it. */
export function describeRecurrence(
  rec: Recurrence | undefined,
  anchor: Anchor,
  i18n: Translator,
): string {
  if (rec === undefined) return i18n.t('recurrence.none');
  const draft = draftFromRecurrence(rec, anchor);
  if (draft === null) return i18n.t('recurrence.custom');
  const summary = describeDraft(draft, anchor, i18n);
  if (draft.end === 'count') return i18n.t('recurrence.count', { summary, n: draft.count });
  if (draft.end === 'until' && draft.until !== null) {
    return i18n.t('recurrence.until', { summary, date: dateText(draft.until, i18n.locale) });
  }
  return summary;
}
