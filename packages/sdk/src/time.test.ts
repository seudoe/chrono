import { describe, expect, it } from 'vitest';
import { ItemInputSchema } from '@synqroy/protocol';
import { recurrence, time } from './time.js';

const accepted = (temporal: unknown, rec?: unknown) =>
  ItemInputSchema.safeParse({
    title: 't',
    temporal,
    ...(rec === undefined ? {} : { recurrence: rec }),
  }).success;

describe('time helpers', () => {
  it('build values the host accepts', () => {
    expect(accepted(time.moment('2026-03-01T10:00', 'Europe/London'))).toBe(true);
    expect(accepted(time.allDay('2026-01-26'))).toBe(true);
    expect(
      accepted(
        time.interval(time.fromEpochSeconds(1_800_000_000), time.fromEpochSeconds(1_800_003_600)),
        recurrence.every('PT34H', { count: 3 }),
      ),
    ).toBe(true);
    expect(accepted(time.allDay('2026-01-26'), recurrence.rule('RRULE:FREQ=YEARLY'))).toBe(true);
  });

  it('reads local times in the given zone, across a clock change', () => {
    expect(time.parseISO('2026-03-28T09:00', 'Europe/London')).toBe('2026-03-28T09:00:00Z');
    expect(time.parseISO('2026-03-30T09:00', 'Europe/London')).toBe('2026-03-30T08:00:00Z');
    expect(time.parseISO('2026-03-30T09:00+05:30')).toBe('2026-03-30T03:30:00Z');
  });

  it('takes the first of a repeated time and moves a skipped one forward', () => {
    // London, 2026: clocks jump 01:00 to 02:00 on 29 March and repeat 01:00 to 02:00 on 25 October.
    expect(time.parseISO('2026-03-29T01:30', 'Europe/London')).toBe('2026-03-29T01:30:00Z');
    expect(time.parseISO('2026-10-25T01:30', 'Europe/London')).toBe('2026-10-25T00:30:00Z');
    expect(time.parseISO('2026-01-01T05:45', 'Asia/Kathmandu')).toBe('2026-01-01T00:00:00Z');
    expect(time.parseISO('2026-01-01T00:00:00.5-0330')).toBe('2026-01-01T03:30:00.500Z');
  });

  it('treats the end date of whole days as exclusive', () => {
    expect(time.allDay('2026-12-31')).toMatchObject({ endDate: '2027-01-01' });
    expect(() => time.allDay('2026-01-02', '2026-01-02')).toThrow(/after/);
  });

  it.each([
    () => time.allDay('2026-02-30'),
    () => time.allDay('26 January'),
    () => time.parseISO('2026-01-26'),
    () => time.parseISO('2026-13-01T00:00Z'),
    () => time.moment('2026-01-26T10:00', 'Mars/Olympus'),
    () => time.interval('2026-01-02T00:00Z', '2026-01-01T00:00Z'),
    () => time.fromEpochSeconds(Number.NaN),
    () => recurrence.rule('BYDAY=MO'),
    () => recurrence.every('P1D'),
  ])('rejects bad input before it is sent (%#)', (make) => {
    expect(make).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }) as never);
  });
});
