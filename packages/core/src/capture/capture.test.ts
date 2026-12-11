import { describe, expect, it } from 'vitest';
import type { ItemTemporal } from '../model/item.js';
import type { IanaZone, Instant } from '../time/time.js';
import { parseCaptureAnswer, type CaptureCandidate } from './candidates.js';
import { findDuplicate, matchFolder } from './match.js';
import { normalizeCandidate, parseRepeatText, type CaptureDraft } from './normalize.js';
import { guessZone } from './zones.js';

const zone = 'Asia/Kolkata' as IanaZone;
// Wednesday 9 December 2026, 14:30 in Kolkata.
const context = { now: '2026-12-09T09:00:00Z' as Instant, zone, locale: 'en-IN' };

const candidate = (
  when: Partial<CaptureCandidate['when']>,
  extra: Record<string, unknown> = {},
): CaptureCandidate => {
  const answer = parseCaptureAnswer({
    candidates: [{ title: 'Thing', semanticType: 'event', when, ambiguities: [], ...extra }],
  });
  const first = answer?.candidates[0];
  if (first === undefined) throw new Error('not a candidate');
  return first;
};
const read = (
  when: Partial<CaptureCandidate['when']>,
  extra: Record<string, unknown> = {},
): { draft: CaptureDraft; notes: readonly string[] } => {
  const r = normalizeCandidate(candidate(when, extra), context);
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('reading the answer', () => {
  it('accepts nulls, trims, and drops only the entries that are unusable', () => {
    const answer = parseCaptureAnswer({
      candidates: [
        {
          title: '  Hackathon ',
          semanticType: 'party',
          when: { date: '12-20', startTime: null, weekday: 'someday' },
          location: ' ',
          ambiguities: null,
        },
        { semanticType: 'event' },
      ],
    });
    expect(answer?.candidates).toHaveLength(1);
    expect(answer?.candidates[0]).toMatchObject({
      title: 'Hackathon',
      semanticType: 'event',
      ambiguities: [],
    });
    expect(answer?.candidates[0]?.location).toBeUndefined();
  });

  it('tells "nothing found" from "not an answer"', () => {
    expect(parseCaptureAnswer({ candidates: [], noEventsReason: ' A cat. ' })).toEqual({
      candidates: [],
      noEventsReason: 'A cat.',
    });
    expect(parseCaptureAnswer({ candidates: [] })).toEqual({ candidates: [] });
    expect(parseCaptureAnswer({ candidates: [{}] })).toBeUndefined();
    expect(parseCaptureAnswer({ items: [] })).toBeUndefined();
    expect(parseCaptureAnswer('no')).toBeUndefined();
  });
});

describe('dates and times', () => {
  it('assumes the next such day when the year is missing', () => {
    expect(read({ date: '12-20' }).draft.temporal).toEqual({
      shape: 'calendar_period',
      startDate: '2026-12-20',
      endDate: '2026-12-21',
      granularity: 'day',
    });
    const past = read({ date: '01-05' });
    expect(past.draft.temporal).toMatchObject({ startDate: '2027-01-05' });
    expect(past.notes).toContain('Year assumed: 2027');
    expect(read({ date: '02-29' }).draft.temporal).toMatchObject({ startDate: '2028-02-29' });
  });

  it('keeps a written year, and says when it is past', () => {
    expect(read({ date: '2026-12-01' }).notes).toContain('This date is in the past');
  });

  it('takes the next weekday, today included', () => {
    expect(read({ weekday: 'wednesday' }).draft.temporal).toMatchObject({
      startDate: '2026-12-09',
    });
    expect(read({ weekday: 'monday' }).draft.temporal).toMatchObject({ startDate: '2026-12-14' });
  });

  it('keeps a range of days together', () => {
    expect(read({ date: '12-20', endDate: '12-21' }).draft.temporal).toMatchObject({
      startDate: '2026-12-20',
      endDate: '2026-12-22',
    });
    expect(read({ date: '12-20', endDate: 'later' }).notes).toContain(
      'The end date could not be read',
    );
  });

  it('assumes an hour for an event without an end, and rolls over midnight', () => {
    const open = read({ date: '12-20', startTime: '9:00' });
    expect(open.draft.temporal).toMatchObject({
      start: '2026-12-20T03:30:00Z',
      end: '2026-12-20T04:30:00Z',
    });
    expect(open.notes).toContain('End not given: one hour was assumed');
    const late = read({ date: '12-20', startTime: '23:00', endTime: '01:00' });
    expect(late.draft.temporal).toMatchObject({ end: '2026-12-20T19:30:00Z' });
    expect(late.notes).toContain('It ends after midnight');
  });

  it('makes deadlines moments, at the end of the day when no time is given', () => {
    const open = read({ date: '12-15' }, { semanticType: 'deadline' });
    expect(open.draft.temporal).toEqual({ shape: 'moment', at: '2026-12-15T18:29:00Z', zone });
    expect(open.draft.availability).toBe('free');
    expect(open.notes).toContain('Time not given: set to the end of the day');
    const timed = read({ date: '12-15', endTime: '17:00' }, { semanticType: 'deadline' });
    expect(timed.draft.temporal).toMatchObject({ at: '2026-12-15T11:30:00Z' });
  });

  it('makes reminders and timed tasks moments', () => {
    expect(read({ date: '12-15' }, { semanticType: 'reminder' }).draft.temporal).toMatchObject({
      shape: 'moment',
      at: '2026-12-15T03:30:00Z',
    });
    expect(
      read({ date: '12-15', startTime: '10:00' }, { semanticType: 'task' }).draft.temporal.shape,
    ).toBe('moment');
  });

  it('reads written time zones and flags the doubtful ones', () => {
    const utc = read({ date: '12-20', startTime: '10:00', zoneText: 'UTC' });
    expect(utc.draft.temporal).toMatchObject({ start: '2026-12-20T10:00:00Z' });
    expect(guessZone('Pacific Time', zone, 'en-IN').note).toContain('not known');
    expect(guessZone('PT', zone, 'en-IN').zone).toBe('America/Los_Angeles');
    expect(guessZone('IST', zone, 'en-IN')).toEqual({ zone: 'Asia/Kolkata' });
    expect(guessZone('IST', 'Europe/Dublin' as IanaZone, 'en-IE').zone).toBe('Europe/Dublin');
    expect(guessZone('IST', 'UTC' as IanaZone, 'en-US').note).toBeDefined();
    expect(guessZone('CST', zone, 'en-IN').note).toBeDefined();
    expect(guessZone('BST', zone, 'en-IN').zone).toBe('Europe/London');
    expect(guessZone('Europe/Berlin', zone, 'en-IN')).toEqual({ zone: 'Europe/Berlin' });
  });

  it('refuses to invent a date', () => {
    for (const when of [{}, { date: 'soon' }, { date: '13-40' }, { startTime: '10:00' }]) {
      expect(normalizeCandidate(candidate(when), context).ok).toBe(false);
    }
    expect(read({ date: '12-20', startTime: '25:00' }).notes.join()).toContain('could not be read');
  });

  it('carries the other details over', () => {
    const { draft, notes } = read(
      { date: '12-20' },
      {
        priorityHint: 'critical',
        location: 'Hall 2',
        url: 'https://example.com/a',
        description: 'Bring ID',
        recurrenceText: 'every Tuesday',
        ambiguities: ['Venue may change'],
      },
    );
    expect(draft).toMatchObject({
      priority: 4,
      location: 'Hall 2',
      url: 'https://example.com/a',
      description: 'Bring ID',
      recurrence: { kind: 'rule', rrule: 'FREQ=WEEKLY;BYDAY=TU' },
    });
    expect(notes).toContain('Venue may change');
    const odd = read({ date: '12-20' }, { url: 'javascript:x', recurrenceText: 'now and then' });
    expect(odd.draft.url).toBeUndefined();
    expect(odd.draft.recurrence).toBeUndefined();
    expect(odd.notes).toContain('Not set to repeat: "now and then"');
  });
});

describe('repeat phrases', () => {
  it.each([
    ['Daily', 'FREQ=DAILY'],
    ['annually', 'FREQ=YEARLY'],
    ['fortnightly', 'FREQ=WEEKLY;INTERVAL=2'],
    ['every week', 'FREQ=WEEKLY'],
    ['every other week', 'FREQ=WEEKLY;INTERVAL=2'],
    ['every 3 months', 'FREQ=MONTHLY;INTERVAL=3'],
    ['every weekday', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
    ['Mondays and Thursdays', 'FREQ=WEEKLY;BYDAY=MO,TH'],
    ['every Friday.', 'FREQ=WEEKLY;BYDAY=FR'],
    ['every Tuesday and Thursday at 10:30 starting next week', 'FREQ=WEEKLY;BYDAY=TU,TH'],
  ])('reads %s', (phrase, rule) => {
    expect(parseRepeatText(phrase)).toBe(rule);
  });

  it.each(['Tuesday', 'sometimes', 'every second Tuesday', 'every week from May till June', ''])(
    'leaves "%s" alone',
    (phrase) => {
      expect(parseRepeatText(phrase)).toBeUndefined();
    },
  );
});

describe('folders and duplicates', () => {
  const folders = [
    { path: 'Career/Hackathons' },
    { path: 'College/Exams' },
    { path: 'School/Exams' },
  ];

  it('matches a path or an unambiguous name', () => {
    expect(matchFolder('career / hackathons', folders)?.path).toBe('Career/Hackathons');
    expect(matchFolder('Hackathons', folders)?.path).toBe('Career/Hackathons');
    expect(matchFolder('Exams', folders)).toBeUndefined();
    expect(matchFolder('Work/Hackathons', folders)).toBeUndefined();
    expect(matchFolder(' / ', folders)).toBeUndefined();
  });

  it('spots the same thing on the same day', () => {
    const day = (startDate: string): ItemTemporal =>
      ({ shape: 'calendar_period', startDate, endDate: '2027-01-01', granularity: 'day' }) as never;
    const existing = [
      { title: 'HackIndia registration closes', temporal: day('2026-12-15') },
      {
        title: 'Dentist',
        temporal: { shape: 'moment', at: '2026-12-16T04:00:00Z', zone } as ItemTemporal,
      },
    ];
    const find = (title: string, date: string) =>
      findDuplicate({ title, temporal: day(date) }, existing, zone)?.title;
    expect(find('HackIndia Registration', '2026-12-15')).toBe('HackIndia registration closes');
    expect(find('HackIndia Registration', '2026-12-18')).toBeUndefined();
    expect(find('Dentist!', '2026-12-16')).toBe('Dentist');
    expect(find('Exam', '2026-12-16')).toBeUndefined();
    expect(find('???', '2026-12-16')).toBeUndefined();
  });
});
