import { describe, expect, it } from 'vitest';
import { parsePlainDate, parseZone, type Recurrence } from '@kalends/core';
import { createTranslator } from '../i18n/translator.js';
import {
  defaultDraft,
  describeRecurrence,
  draftFromRecurrence,
  monthlyModes,
  presetOf,
  recurrenceForPreset,
  recurrenceFromDraft,
  type Anchor,
} from './recurrence-model.js';

const ok = <T>(r: { ok: true; value: T } | { ok: false }): T => {
  if (!r.ok) throw new Error('expected ok');
  return r.value;
};
const zone = ok(parseZone('Europe/London'));
// 2026-03-09 is the 2nd Monday of March.
const anchor: Anchor = { date: ok(parsePlainDate('2026-03-09')), zone, allDay: false };
const allDay: Anchor = { ...anchor, allDay: true };
const i18n = createTranslator('en-GB');
const rule = (rrule: string, extra: Partial<Recurrence> = {}): Recurrence =>
  ({ kind: 'rule', rrule, ...extra }) as Recurrence;

describe('recurrenceFromDraft', () => {
  it('weekly on the anchor day omits BYDAY', () => {
    expect(recurrenceFromDraft(defaultDraft(anchor), anchor)).toEqual(rule('FREQ=WEEKLY'));
  });

  it('sorts weekdays and keeps the interval', () => {
    const r = recurrenceFromDraft(
      { ...defaultDraft(anchor), interval: 2, weekdays: ['FR', 'MO', 'FR'] },
      anchor,
    );
    expect(r).toEqual(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR'));
  });

  it('monthly nth and last weekday', () => {
    const d = { ...defaultDraft(anchor), unit: 'months' as const, monthly: 'weekday' as const };
    expect(recurrenceFromDraft(d, anchor)).toEqual(rule('FREQ=MONTHLY;BYDAY=2MO'));
    const last: Anchor = { ...anchor, date: ok(parsePlainDate('2026-03-30')) };
    expect(monthlyModes(last)).toEqual(['monthday', 'lastWeekday']);
    expect(recurrenceFromDraft({ ...d, monthly: 'lastWeekday' }, last)).toEqual(
      rule('FREQ=MONTHLY;BYDAY=-1MO'),
    );
  });

  it('skip only applies to days missing from some months', () => {
    const d = { ...defaultDraft(anchor), unit: 'months' as const, skip: 'backward' as const };
    expect(recurrenceFromDraft(d, anchor)).toEqual(rule('FREQ=MONTHLY'));
    const late: Anchor = { ...anchor, date: ok(parsePlainDate('2026-01-31')) };
    expect(recurrenceFromDraft(d, late)).toEqual(rule('FREQ=MONTHLY', { skip: 'backward' }));
  });

  it('until is a date for all-day items and end-of-day instant otherwise', () => {
    const d = {
      ...defaultDraft(anchor),
      unit: 'days' as const,
      end: 'until' as const,
      until: ok(parsePlainDate('2026-06-30')),
    };
    expect(recurrenceFromDraft(d, allDay)).toEqual(rule('FREQ=DAILY;UNTIL=20260630'));
    // BST: 23:59:59.999 local = 22:59:59.999Z, serialized at second precision.
    const timed = recurrenceFromDraft(d, anchor);
    expect(timed.kind === 'rule' && timed.rrule).toMatch(/^FREQ=DAILY;UNTIL=20260630T225959Z$/);
  });

  it('minutes and hours become interval recurrences with the 15-minute floor', () => {
    const r = recurrenceFromDraft(
      { ...defaultDraft(anchor), unit: 'minutes', interval: 5, end: 'count', count: 3 },
      anchor,
    );
    expect(r).toMatchObject({ kind: 'interval', every: 'PT15M', count: 3 });
    const h = recurrenceFromDraft({ ...defaultDraft(anchor), unit: 'hours', interval: 2 }, anchor);
    expect(h).toEqual({ kind: 'interval', every: 'PT2H' });
  });
});

describe('draftFromRecurrence', () => {
  it('round-trips what the form produces', () => {
    const drafts = [
      { ...defaultDraft(anchor), weekdays: ['MO', 'WE'] as const, end: 'count' as const, count: 4 },
      { ...defaultDraft(anchor), unit: 'months' as const, monthly: 'weekday' as const },
      { ...defaultDraft(anchor), unit: 'years' as const, interval: 3 },
      { ...defaultDraft(anchor), unit: 'hours' as const, interval: 6 },
      {
        ...defaultDraft(anchor),
        unit: 'days' as const,
        end: 'until' as const,
        until: ok(parsePlainDate('2026-04-01')),
      },
    ];
    for (const d of drafts) {
      const rec = recurrenceFromDraft(d, anchor);
      expect(
        recurrenceFromDraft(draftFromRecurrence(rec, anchor) ?? defaultDraft(anchor), anchor),
      ).toEqual(rec);
    }
  });

  it('falls back to raw text for rules the form cannot show', () => {
    for (const r of [
      'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
      'FREQ=YEARLY;BYMONTH=1,7',
      'FREQ=MONTHLY;BYMONTHDAY=15',
      'FREQ=MONTHLY;BYDAY=3MO',
      'FREQ=WEEKLY;BYDAY=1MO',
      'FREQ=DAILY;BYDAY=MO',
      'not a rule',
    ]) {
      expect(draftFromRecurrence(rule(r), anchor), r).toBeNull();
    }
    expect(draftFromRecurrence(rule('FREQ=DAILY', { rdates: [anchor.date] }), anchor)).toBeNull();
    expect(
      draftFromRecurrence({ kind: 'interval', every: 'PT90S' } as Recurrence, anchor),
    ).toBeNull();
  });
});

describe('presets and summaries', () => {
  it('recognises presets, including non-canonical text', () => {
    expect(presetOf(undefined, anchor)).toBe('none');
    expect(presetOf(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'), anchor)).toBe('weekdays');
    expect(presetOf(rule('FREQ=WEEKLY;INTERVAL=1;WKST=MO'), anchor)).toBe('weekly');
    expect(presetOf(rule('FREQ=WEEKLY;BYDAY=MO'), anchor)).toBe('weekly');
    expect(presetOf(rule('FREQ=WEEKLY;BYDAY=TU'), anchor)).toBe('custom');
    for (const p of ['daily', 'monthly', 'yearly'] as const) {
      expect(presetOf(recurrenceForPreset(p, anchor) ?? undefined, anchor)).toBe(p);
    }
  });

  it('describes rules in words', () => {
    const say = (rec: Recurrence | undefined, a: Anchor = anchor) =>
      describeRecurrence(rec, a, i18n);
    expect(say(undefined)).toBe(i18n.t('recurrence.none'));
    expect(say(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'))).toBe('Every weekday');
    expect(say(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=4'))).toMatch(/Monday and Friday.*4/);
    expect(say(rule('FREQ=MONTHLY;BYDAY=2MO'))).toMatch(/second Monday/);
    expect(say({ kind: 'interval', every: 'PT1H' } as Recurrence)).toBe('Hourly');
    expect(say(rule('FREQ=DAILY;UNTIL=20260630'), allDay)).toMatch(/30 Jun 2026/);
    expect(say(rule('FREQ=YEARLY;BYMONTH=1,7'))).toBe(i18n.t('recurrence.custom'));
  });
});
