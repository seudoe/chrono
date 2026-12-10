import { describe, expect, it } from 'vitest';
import {
  ExtScheduler,
  MAX_BACKOFF_MS,
  parseDuration,
  type JobSpec,
  type JobState,
  type JobStore,
} from './scheduler.js';

const mem = (): JobStore & { all: Map<string, JobState> } => {
  const all = new Map<string, JobState>();
  return {
    all,
    get: (e, j) => all.get(`${e}/${j}`),
    put: (e, j, s) => void all.set(`${e}/${j}`, s),
    remove: (e, j) => void all.delete(`${e}/${j}`),
  };
};
const job = (over: Partial<JobSpec> = {}): JobSpec => ({
  id: 'sync',
  every: 'PT1H',
  requires: 'none',
  runOn: 'any',
  ...over,
});
function make(opts: { online?: boolean; ac?: boolean } = {}) {
  let t = 0;
  const store = mem();
  const s = new ExtScheduler(store, {
    clock: () => t,
    online: () => opts.online ?? true,
    onAc: () => opts.ac ?? true,
    random: () => 0.5,
  });
  return {
    s,
    store,
    at: (ms: number) => {
      t = ms;
    },
  };
}

describe('parseDuration', () => {
  it('parses the supported ISO subset and rejects the rest', () => {
    expect(parseDuration('PT15M')).toBe(900_000);
    expect(parseDuration('PT1H30M')).toBe(5_400_000);
    expect(parseDuration('P1D')).toBe(86_400_000);
    expect(parseDuration('PT90S')).toBe(90_000);
    for (const bad of ['P', 'PT', '1H', 'PT-1H', 'P1Y', 'PT0S', '', 'PTH'])
      expect(parseDuration(bad)).toBeUndefined();
  });
});

describe('ExtScheduler', () => {
  it('first run is one interval after install, with jitter', () => {
    const { s, store } = make();
    s.sync('a.b', [job({ jitter: 'PT10M' })]);
    expect(store.get('a.b', 'sync')?.nextRunAt).toBe(3_600_000 + 300_000);
  });
  it('runs when due and not before', () => {
    const { s, at } = make();
    s.sync('a.b', [job()]);
    at(3_599_999);
    expect(s.due('a.b', [job()])).toEqual([]);
    at(3_600_000);
    expect(s.due('a.b', [job()]).length).toBe(1);
    expect(s.due('a.b', [job()]).length).toBe(0);
  });
  it('coalesces a long absence into one run flagged missed, not a burst', () => {
    const { s, at, store } = make();
    s.sync('a.b', [job()]);
    at(10 * 3_600_000);
    const d = s.due('a.b', [job()]);
    expect(d.length).toBe(1);
    expect(d[0]?.missed).toBe(true);
    expect(store.get('a.b', 'sync')?.nextRunAt).toBe(11 * 3_600_000);
  });
  it('never runs more often than every 15 minutes', () => {
    const { s, at } = make();
    const j = job({ every: 'PT1M' });
    s.sync('a.b', [j]);
    at(60_000);
    expect(s.due('a.b', [j]).length).toBe(0);
    at(15 * 60_000);
    expect(s.due('a.b', [j]).length).toBe(1);
  });
  it('waits for network and AC power when the job asks', () => {
    const off = make({ online: false, ac: false });
    const j = job({ requires: 'network', runOn: 'ac' });
    off.s.sync('a.b', [j]);
    off.at(3_600_000);
    expect(off.s.due('a.b', [j])).toEqual([]);
    const on = make();
    on.s.sync('a.b', [j]);
    on.at(3_600_000);
    expect(on.s.due('a.b', [j]).length).toBe(1);
  });
  it('backs off after failures, caps the delay, and resets on success', () => {
    const { s, at, store } = make();
    s.sync('a.b', [job()]);
    at(3_600_000);
    s.due('a.b', [job()]);
    s.failed('a.b', job());
    expect(store.get('a.b', 'sync')?.nextRunAt).toBe(3_600_000 + 2 * 3_600_000);
    for (let i = 0; i < 10; i++) s.failed('a.b', job());
    expect((store.get('a.b', 'sync')?.nextRunAt ?? 0) - 3_600_000).toBe(MAX_BACKOFF_MS);
    s.succeeded('a.b', job());
    expect(store.get('a.b', 'sync')?.failures).toBe(0);
  });
  it('removes jobs the extension no longer declares (update)', () => {
    const { s, store } = make();
    s.sync('a.b', [job(), job({ id: 'old' })]);
    s.sync('a.b', [job()], ['sync', 'old']);
    expect(store.get('a.b', 'old')).toBeUndefined();
    expect(store.get('a.b', 'sync')).toBeDefined();
  });
  it('reports the earliest wake time', () => {
    const { s } = make();
    s.sync('a.b', [job(), job({ id: 'x', every: 'PT30M' })]);
    expect(s.nextWake('a.b', [job(), job({ id: 'x', every: 'PT30M' })])).toBe(1_800_000);
  });
});
