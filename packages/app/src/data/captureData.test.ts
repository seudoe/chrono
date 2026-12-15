import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSequentialIdGenerator, type IanaZone, type Instant } from '@kalends/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureOp, type Review } from './captureData.js';
import { DataService } from './service.js';

const ZONE = 'Asia/Kolkata' as IanaZone;
const NOW = '2026-12-09T09:00:00Z' as Instant;
let dir: string;
let svc: DataService;
let clock: number;

beforeEach(() => {
  clock = Date.parse(NOW);
  dir = mkdtempSync(join(tmpdir(), 'kalends-capture-'));
  svc = new DataService({
    dir,
    appVersion: '0.0.0',
    platform: 'test',
    systemZone: ZONE,
    now: () => new Date((clock += 1000)).toISOString().replace('.000Z', 'Z') as Instant,
    ids: createSequentialIdGenerator(),
  });
});
afterEach(() => {
  svc.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows may hold the WAL briefly */
  }
});

const found = (...candidates: Record<string, unknown>[]) => ({
  candidates: candidates.map((c) => ({ semanticType: 'event', ambiguities: [], ...c })),
});
const review = (data: unknown, defaultDirectoryId: string | null = null): Review => {
  const r = captureOp(svc, 'review', {
    data,
    zone: ZONE,
    locale: 'en-IN',
    now: NOW,
    defaultDirectoryId,
  });
  if (!r.ok) throw new Error(r.error.message);
  return r.value as Review;
};
const entries = (data: unknown, folder: string | null = null) => {
  const r = review(data, folder);
  if (r.kind !== 'read') throw new Error('unreadable');
  return r.entries;
};
const items = (): { title: string; json: string }[] =>
  svc.db.all('SELECT title, json FROM items WHERE deleted_at IS NULL ORDER BY title');
const folder = (name: string, parentId: string | null = null) => {
  const r = svc.directoriesCreate({ parentId, name });
  if (!r.ok) throw new Error(r.error.message);
  return r.value.id;
};

describe('captures against the calendar', () => {
  it('places entries, offers missing folders and spots duplicates', () => {
    const career = folder('Career');
    const inbox = folder('Inbox');
    folder('Hackathons', career);
    svc.itemsCreate({
      draft: {
        title: 'HackIndia registration closes',
        semanticType: 'deadline',
        temporal: { shape: 'moment', at: '2026-12-15T12:00:00Z', zone: ZONE },
      },
    });
    const [dup, hinted, missing, bad] = entries(
      found(
        { title: 'HackIndia registration', semanticType: 'deadline', when: { date: '12-15' } },
        { title: 'Demo day', when: { date: '12-20' }, destinationHint: 'hackathons' },
        { title: 'Talk', when: { date: '12-21' }, destinationHint: 'College/Talks' },
        { title: 'Someday', when: {} },
      ),
      inbox,
    );
    expect(dup?.duplicate).toContain('HackIndia registration closes');
    expect(dup?.directoryId).toBe(inbox);
    expect(hinted?.directoryId).not.toBe(inbox);
    expect(hinted?.createPath).toBeUndefined();
    expect(missing).toMatchObject({ createPath: 'College/Talks', directoryId: inbox });
    expect(bad).toMatchObject({ invalid: 'No date was found.', when: '' });
  });

  it('says when something will repeat', () => {
    const [weekly] = entries(
      found({ title: 'Mentor hours', when: { date: '12-16' }, recurrenceText: 'every Wednesday' }),
    );
    expect(weekly?.when).toContain('repeats: every Wednesday');
  });

  it('adds what was accepted, marked as a capture, and undoes it together', () => {
    folder('College');
    const [a, b] = entries(
      found(
        { title: 'A', when: { date: '12-20' } },
        { title: 'B', when: { date: '12-21', startTime: '10:00' } },
      ),
    );
    const added = captureOp(svc, 'add', {
      entries: [
        { draft: a?.draft, directoryId: null, createPath: 'College/Talks' },
        { draft: b?.draft, directoryId: null },
      ],
    });
    if (!added.ok) throw new Error(added.error.message);
    expect(items().map((i) => i.title)).toEqual(['A', 'B']);
    expect(items()[0]?.json).toContain('"kind":"capture"');
    const paths = captureOp(svc, 'folders', {});
    expect(JSON.stringify(paths)).toContain('College/Talks');
    expect(JSON.stringify(paths).match(/"path":"College"/g)).toHaveLength(1);
    expect(captureOp(svc, 'undo', added.value).ok).toBe(true);
    expect(items()).toEqual([]);
    expect(captureOp(svc, 'undo', added.value).ok).toBe(false);
  });

  it('says when an answer is not one, and refuses bad input', () => {
    expect(review('nonsense')).toEqual({ kind: 'unreadable' });
    expect(review({ candidates: [], noEventsReason: 'A photo.' })).toMatchObject({
      kind: 'read',
      reason: 'A photo.',
    });
    const bad = captureOp(svc, 'add', {
      entries: [{ draft: { temporal: { shape: 'x' } }, directoryId: null }],
    });
    expect(bad.ok).toBe(false);
    expect(captureOp(svc, 'nothing', {}).ok).toBe(false);
  });
});
