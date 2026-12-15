/**
 * Performance budgets of @kalends/core (prompt 02 §16), enforced in CI by `pnpm bench`.
 *
 * Measured on the BUILT package (`dist`, what ships) in a fresh Node process, as the MEDIAN of
 * timed samples after warm-up. Why not the mean inside the vitest worker (decision log N16):
 * the same code shows 35–80 ms run-to-run there, driven by V8 pretenuring/GC decisions in the
 * worker, so a gate on it flakes. `bench/*.bench.ts` still report through `vitest bench`.
 *
 * Usage: node bench/budgets.mjs   (after `pnpm build`)
 */
import { expand, instantFromEpochMs, instantToEpochMs } from '@kalends/core';

const HOUR = 3_600_000;
const ZONES = ['America/New_York', 'Europe/London', 'Asia/Kolkata'];
const RULES = [
  'FREQ=DAILY',
  'FREQ=WEEKLY;BYDAY=MO,WE,FR',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU',
  'FREQ=MONTHLY;BYDAY=2TU',
  'FREQ=MONTHLY;BYMONTHDAY=-1',
  'FREQ=YEARLY',
];

/** A full-size item, like the app stores (19 fields). */
function item(n, temporal, rrule) {
  return {
    id: `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`,
    ownerScope: { type: 'user', id: '01900000-0000-7000-8000-00000000aaaa' },
    directoryId: null,
    title: 'Standup',
    semanticType: 'event',
    temporal,
    availability: 'busy',
    priority: 2,
    status: 'planned',
    tags: [],
    createdBy: { type: 'user', id: '01900000-0000-7000-8000-00000000aaaa' },
    source: { kind: 'personal' },
    managedBy: null,
    syncMode: 'none',
    metadata: {},
    revision: 0,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    recurrence: { kind: 'rule', rrule },
  };
}

const base = instantToEpochMs('2025-01-01T09:00:00Z');
const many = Array.from({ length: 5000 }, (_, i) => {
  const start = base + (i % 400) * 24 * HOUR + (i % 9) * HOUR;
  const zone = ZONES[i % ZONES.length];
  // Mixed shapes, as in a real calendar: mostly intervals, some moments.
  const temporal =
    i % 10 === 9
      ? { shape: 'moment', at: instantFromEpochMs(start), zone }
      : {
          shape: 'interval',
          start: instantFromEpochMs(start),
          startZone: zone,
          end: instantFromEpochMs(start + HOUR),
          endZone: zone,
        };
  return item(i + 1, temporal, RULES[i % RULES.length]);
});
const daily = item(
  1,
  { shape: 'moment', at: '2026-01-01T14:00:00Z', zone: 'America/New_York' },
  'FREQ=DAILY',
);

const year = { start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z' };
const month = { start: '2027-03-01T00:00:00Z', end: '2027-04-01T00:00:00Z' };

function check(name, fn) {
  const r = fn();
  if (!r) throw new Error(`${name}: sanity check failed`);
}
check('daily', () => {
  const r = expand(daily, [], year);
  return r.ok && r.value.occurrences.length === 365;
});
check('many', () => many.every((s) => expand(s, [], month).ok));

/** Median ms of `samples` timed runs after `warmup` untimed ones. */
function median(fn, { warmup, samples }) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < samples; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { median: times[Math.floor(samples / 2)], min: times[0], max: times[samples - 1] };
}

const budgets = [
  {
    name: 'daily series, 1 year',
    budgetMs: 2,
    fn: () => expand(daily, [], year),
    opts: { warmup: 200, samples: 500 },
  },
  {
    name: '5 000 series, 1-month window',
    budgetMs: 50,
    fn: () => {
      for (const s of many) expand(s, [], month);
    },
    opts: { warmup: 10, samples: 31 },
  },
];

let failed = false;
for (const b of budgets) {
  const r = median(b.fn, b.opts);
  const ok = r.median < b.budgetMs;
  failed ||= !ok;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${b.name.padEnd(30)} median ${r.median.toFixed(2)} ms` +
      `  (budget ${String(b.budgetMs)} ms; min ${r.min.toFixed(2)}, max ${r.max.toFixed(2)})`,
  );
}
process.exitCode = failed ? 1 : 0;
