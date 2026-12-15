// The same data service the desktop runs, on the browser's database engine.
import { buildHandlers } from '@kalends/app/data/handlers';
import { handleCall } from '@kalends/app/data/rpc';
import { DataService } from '@kalends/app/data/service';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDb, prepare } from '../src/platform/db.js';

beforeAll(() => prepare({ memory: true }));

describe('the browser database', () => {
  it('commits a transaction or leaves nothing', () => {
    const db = openDb('/t.db');
    db.exec('CREATE TABLE t (a INTEGER, b TEXT)');
    db.immediate(() => db.run('INSERT INTO t VALUES (?, ?)', [1, 'x']));
    expect(() =>
      db.immediate(() => {
        db.run('INSERT INTO t VALUES (?, ?)', [2, 'y']);
        throw new Error('stop');
      }),
    ).toThrow('stop');
    expect(db.all('SELECT a, b FROM t')).toEqual([{ a: 1, b: 'x' }]);
    expect(db.get('SELECT a FROM t WHERE a = ?', [9])).toBeUndefined();
    expect(db.run('DELETE FROM t').changes).toBe(1);
    db.close();
  });

  it('runs the calendar: migrations, a folder, an item, search and undo', () => {
    const changes: unknown[] = [];
    const service = new DataService({
      dir: '/kalends',
      appVersion: '0.0.0',
      platform: 'web',
      systemZone: 'UTC',
      onChange: (batch) => changes.push(batch),
    });
    const handlers = buildHandlers(service);
    const call = (channel: string, params: unknown): unknown => {
      const r = handleCall(handlers, channel, params);
      if (!r.ok) throw new Error(`${channel}: ${r.error.message}`);
      return r.value;
    };
    const folder = call('directories.create', { name: 'Work', parentId: null }) as { id: string };
    call('items.create', {
      draft: {
        title: 'Standup in the browser',
        semanticType: 'event',
        directoryId: folder.id,
        temporal: {
          shape: 'interval',
          start: '2026-12-15T09:00:00Z',
          startZone: 'UTC',
          end: '2026-12-15T09:30:00Z',
          endZone: 'UTC',
        },
      },
    });
    const search = () =>
      call('search.query', { text: 'standup', limit: 5, zone: 'UTC' }) as unknown[];
    expect(search()).toHaveLength(1);
    expect(changes.length).toBeGreaterThan(0);
    expect(call('backups.list', {})).toEqual([]);
    call('ops.undo', {});
    expect(search()).toHaveLength(0);
    service.close();
  });
});
