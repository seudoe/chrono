/**
 * Recurrence benchmarks for `vitest bench` reports (trend tracking). The budgets (daily series
 * over a year < 2 ms; a month over 5 000 series < 50 ms) are ENFORCED by bench/budgets.mjs in a
 * fresh Node process: timings inside the test worker vary too much to gate on (decision N16).
 */
import { expect, test } from 'vitest';
import { I, KOLKATA, LONDON, NY, itemId, makeItem } from '../test/fixtures.js';
import { expand, instantFromEpochMs, instantToEpochMs, type Item } from '@kalends/core';

const RULES = [
  'FREQ=DAILY',
  'FREQ=WEEKLY;BYDAY=MO,WE,FR',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU',
  'FREQ=MONTHLY;BYDAY=2TU',
  'FREQ=MONTHLY;BYMONTHDAY=-1',
  'FREQ=YEARLY',
] as const;
const ZONES = [NY, LONDON, KOLKATA] as const;
const HOUR = 3_600_000;
const BASE = instantToEpochMs(I('2025-01-01T09:00:00Z'));

const daily = makeItem({
  id: itemId(1),
  temporal: { shape: 'moment', at: I('2026-01-01T14:00:00Z'), zone: NY },
  recurrence: { kind: 'rule', rrule: 'FREQ=DAILY' },
});

const many: Item[] = Array.from({ length: 5000 }, (_, i) => {
  const start = BASE + (i % 400) * 24 * HOUR + (i % 9) * HOUR;
  const zone = ZONES[i % ZONES.length] ?? NY;
  return makeItem({
    id: itemId(i + 1),
    temporal: {
      shape: 'interval',
      start: instantFromEpochMs(start),
      startZone: zone,
      end: instantFromEpochMs(start + HOUR),
      endZone: zone,
    },
    recurrence: { kind: 'rule', rrule: RULES[i % RULES.length] ?? 'FREQ=DAILY' },
  });
});

test('daily series over one year', async ({ bench }) => {
  const window = { start: I('2026-01-01T00:00:00Z'), end: I('2027-01-01T00:00:00Z') };
  const r = expand(daily, [], window);
  expect(r.ok && r.value.occurrences).toHaveLength(365);
  await bench('expand daily × 1 year', () => {
    expand(daily, [], window);
  }).run();
});

test('5 000 series, one month window', async ({ bench }) => {
  const window = { start: I('2027-03-01T00:00:00Z'), end: I('2027-04-01T00:00:00Z') };
  let total = 0;
  for (const s of many) {
    const r = expand(s, [], window);
    if (r.ok) total += r.value.occurrences.length;
  }
  expect(total).toBeGreaterThan(5000);
  await bench('expand 5 000 series × 1 month', () => {
    for (const s of many) expand(s, [], window);
  }).run();
});
