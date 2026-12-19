/**
 * Data-layer performance budgets (prompt 04 §12). Skipped unless `SYNQROY_PERF=1`, because it
 * seeds tens of thousands of rows: `SYNQROY_PERF=1 pnpm exec vitest run src/data/perf.test.ts`.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';
import { createSequentialIdGenerator } from '@synqroy/core';
import { DataService } from './service.js';

const run = process.env.SYNQROY_PERF === '1';
const SEARCH_ITEMS = 50_000;
const OCCURRENCES = 5_000;

interface Seeded {
  all: (sql: string, p?: unknown[]) => Record<string, unknown>[];
  run: (sql: string, p?: unknown[]) => void;
}

describe.skipIf(!run)('performance budgets', { timeout: 600_000 }, () => {
  const keep = process.env.SYNQROY_PERF_KEEP;
  const dir = keep ?? mkdtempSync(join(tmpdir(), 'synqroy-perf-'));
  const svc = new DataService({
    dir,
    appVersion: '0.0.0',
    platform: 'test',
    systemZone: 'UTC',
    ids: createSequentialIdGenerator(),
    onChange: () => undefined,
  });
  afterAll(() => {
    svc.close();
    if (keep !== undefined) return;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* Windows may hold the WAL briefly */
    }
  });
  const db = (svc as unknown as { db: Seeded }).db;
  const pad = (n: number): string => String(n).padStart(2, '0');
  const p95 = (xs: number[]): number =>
    [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0;

  it('month window with 5 000 occurrences', () => {
    const mk = (title: string, rrule: string): void => {
      const r = svc.itemsCreate({
        draft: {
          title,
          semanticType: 'event',
          temporal: {
            shape: 'interval',
            start: '2026-01-01T09:00:00Z',
            startZone: 'UTC',
            end: '2026-01-01T09:30:00Z',
            endZone: 'UTC',
          },
          recurrence: { kind: 'rule', rrule },
        },
      });
      if (!r.ok) throw new Error(r.error.message);
    };
    // ~170 series × ~30 daily occurrences in the month ≈ 5 100 occurrences.
    for (let i = 0; i < 170; i++) mk(`Series ${String(i)}`, 'FREQ=DAILY');
    const times: number[] = [];
    let count = 0;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const r = svc.itemsWindow({
        start: '2026-12-01T00:00:00Z',
        end: '2027-01-01T00:00:00Z',
        viewerZone: 'UTC',
        directoryIds: null,
      });
      times.push(performance.now() - t0);
      count = r.value.entries.length;
    }
    process.stderr.write(`window: ${String(count)} occurrences, p95 ${p95(times).toFixed(1)} ms\n`);
    expect(count).toBeGreaterThanOrEqual(OCCURRENCES);
    expect(p95(times)).toBeLessThan(150);
  });

  it('search over 50 000 items', () => {
    const cols = db
      .all("SELECT name FROM pragma_table_info('items') WHERE name NOT IN ('seq','id','json')")
      .map((r) => String(r.name));
    const list = cols.join(',');
    for (let i = 0; i < 50; i++) {
      const r = svc.itemsCreate({
        draft: {
          title: `Quarterly review meeting topic${pad(i)} budget planning`,
          description: `Discuss roadmap ${String(i)}`,
          semanticType: 'event',
          temporal: {
            shape: 'moment',
            at: '2026-06-01T10:00:00Z',
            zone: 'UTC',
          },
        },
      });
      if (!r.ok) throw new Error(r.error.message);
    }
    // Clone the seed rows with fresh ids until there are enough (FTS triggers index each row).
    const base = db.all('SELECT COUNT(*) AS n FROM items')[0]?.n as number;
    let n = base;
    db.run('BEGIN');
    for (let round = 0; n < SEARCH_ITEMS; round++) {
      db.run(
        `INSERT INTO items(id, ${list}, json)
         SELECT id || '-c${String(round)}', ${list}, json FROM items WHERE id NOT LIKE '%-c%' AND deleted_at IS NULL AND title LIKE 'Quarterly%'`,
      );
      n = db.all('SELECT COUNT(*) AS n FROM items')[0]?.n as number;
    }
    db.run('COMMIT');
    const measure = (text: (i: number) => string, rounds: number): { p: number; hits: number } => {
      const times: number[] = [];
      let hits = 0;
      for (let i = 0; i < rounds; i++) {
        const t0 = performance.now();
        const r = svc.searchQuery({ text: text(i), limit: 50, zone: 'UTC' });
        times.push(performance.now() - t0);
        hits = r.value.length;
      }
      return { p: p95(times), hits };
    };
    // Warm the page cache with one pass (an app that has been open for a minute), then measure.
    measure((i) => `topic${pad(i)}`, 50);
    // Typical: a term that matches about 2 % of the items.
    const typical = measure((i) => `topic${pad((i * 7) % 50)}`, 40);
    // Worst case, reported only: a term present in every item.
    const worst = measure(() => 'budget', 5);
    process.stderr.write(
      `search: ${String(n)} items; typical p95 ${typical.p.toFixed(1)} ms (${String(typical.hits)} hits); match-everything p95 ${worst.p.toFixed(1)} ms
`,
    );
    expect(typical.p).toBeLessThan(50);
    expect(n).toBeGreaterThanOrEqual(SEARCH_ITEMS);
  });
});
