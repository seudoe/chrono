import { describe, expect, it } from 'vitest';
import {
  AlertScheduler,
  DEFAULT_SETTINGS,
  quietUntil,
  type Delivery,
  type Fire,
  type SchedulerSettings,
} from './scheduler.js';

const T0 = Date.parse('2026-12-09T10:00:00Z');
const fire = (key: string, offsetMin: number, extra: Partial<Fire> = {}): Fire => ({
  fireAt: new Date(T0 + offsetMin * 60_000).toISOString(),
  itemId: `item-${key}`,
  title: key,
  dedupeKey: key,
  persistent: false,
  source: 'user',
  missed: false,
  ...extra,
});

function harness(fires: Fire[], settings: Partial<SchedulerSettings> = {}) {
  let now = T0;
  const delivered: Delivery[] = [];
  const seen = new Set<string>();
  const timers: { at: number; fn: () => void }[] = [];
  const s = new AlertScheduler({
    now: () => now,
    zone: () => 'UTC',
    settings: () => Promise.resolve({ ...DEFAULT_SETTINGS, ...settings }),
    upcoming: () => Promise.resolve(fires.filter((f) => !seen.has(f.dedupeKey))),
    markFired: (entries) => {
      const fresh = new Set<string>();
      for (const e of entries)
        if (!seen.has(e.dedupeKey)) {
          seen.add(e.dedupeKey);
          fresh.add(e.dedupeKey);
        }
      return Promise.resolve(fresh);
    },
    deliver: (d) => delivered.push(d),
    setTimer: (fn, ms) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  return {
    s,
    delivered,
    timers,
    advance: async (ms: number) => {
      now += ms;
      await s.recompute();
    },
  };
}

describe('AlertScheduler', () => {
  it('arms one timer to the next fire and delivers it once', async () => {
    const h = harness([fire('a', 10)]);
    await h.s.recompute();
    expect(h.delivered).toHaveLength(0);
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0]?.at).toBe(T0 + 10 * 60_000);
    await h.advance(10 * 60_000);
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0]?.alerts[0]?.missed).toBe(false);
    await h.s.recompute();
    expect(h.delivered).toHaveLength(1); // deduped
  });

  it('labels recent misses and summarises old ones', async () => {
    const h = harness([fire('recent', -10), fire('old1', -300), fire('old2', -200)]);
    await h.s.recompute();
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0]?.alerts.map((f) => [f.title, f.missed])).toEqual([['recent', true]]);
    expect(h.delivered[0]?.summary).toHaveLength(2);
  });

  it('holds alerts during quiet hours and releases them afterwards', async () => {
    const quiet = { enabled: true, start: '09:00', end: '11:00', allowCritical: true };
    const h = harness([fire('normal', -1), fire('critical', -1, { persistent: true })], {
      quietHours: quiet,
    });
    await h.s.recompute();
    expect(h.delivered[0]?.alerts.map((f) => f.title)).toEqual(['critical']);
    expect(h.timers[0]?.at).toBe(Date.parse('2026-12-09T11:00:00Z'));
    await h.advance(61 * 60_000);
    // Held for over an hour, so it arrives as part of the missed summary.
    expect(h.delivered.flatMap((d) => d.summary.map((f) => f.title))).toEqual(['normal']);
  });

  it('honours a pause even for critical alerts', async () => {
    const h = harness([fire('c', -1, { persistent: true })], { pausedUntilMs: T0 + 3_600_000 });
    await h.s.recompute();
    expect(h.delivered).toHaveLength(0);
  });
});

describe('quietUntil', () => {
  const q = { enabled: true, start: '22:00', end: '07:00', allowCritical: false };
  it('handles windows that cross midnight', () => {
    expect(quietUntil(Date.parse('2026-12-09T23:30:00Z'), 'UTC', q)).toBe(
      Date.parse('2026-12-10T07:00:00Z'),
    );
    expect(quietUntil(Date.parse('2026-12-09T12:00:00Z'), 'UTC', q)).toBeNull();
    expect(
      quietUntil(Date.parse('2026-12-09T03:00:00Z'), 'UTC', { ...q, enabled: false }),
    ).toBeNull();
  });
});
