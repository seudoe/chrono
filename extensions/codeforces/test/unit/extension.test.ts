import { time } from 'kalends/sdk';
import { createMockContext, type Mock } from 'kalends/test';
import { afterEach, describe, expect, it } from 'vitest';
import { activate, kinds } from '../../src/extension.js';

const SOON = Math.floor(Date.now() / 1000) + 7 * 86_400;
const contest = (id: number, name: string, start = SOON): object => ({
  id,
  name,
  phase: 'BEFORE',
  startTimeSeconds: start,
  durationSeconds: 7200,
});

let mock: Mock | undefined;
afterEach(async () => {
  await mock?.host.dispose();
});

/** A host whose contest list can be swapped between syncs. */
function host(first: object[]): {
  mock: Mock;
  show: (next: object[]) => void;
  sync: () => unknown;
  titles: () => string[];
} {
  const body = { status: 'OK', result: first };
  mock = createMockContext({
    network: { mocks: [{ url: 'https://codeforces.com/api/*', body }] },
  });
  const made = mock;
  activate(made.ctx);
  return {
    mock: made,
    show: (next) => {
      body.result = next;
    },
    sync: () => made.host.commands.execute('usen.codeforces.sync'),
    titles: () =>
      made.host.items
        .list()
        .filter((i) => i.deletedAt === undefined)
        .map((i) => i.title)
        .sort(),
  };
}

describe('codeforces', () => {
  it('reads the division from the name', () => {
    expect(kinds('Codeforces Round 1140 (Div. 3)')).toEqual(['div3']);
    expect(kinds('Codeforces Global Round 30 (Div. 1 + Div. 2)')).toEqual(['div1', 'div2']);
    expect(kinds('Educational Codeforces Round 197 (Rated for Div. 2)')).toEqual(['educational']);
    expect(kinds('Good Bye 2026')).toEqual(['other']);
  });

  it('provides each upcoming contest, locked, once', async () => {
    const t = host([contest(1, 'Round (Div. 2)'), { ...contest(2, 'Old'), phase: 'FINISHED' }]);
    await t.sync();
    await t.sync();
    const [item, ...more] = t.mock.host.items.list();
    expect(more).toEqual([]);
    expect(item).toMatchObject({
      title: 'Round (Div. 2)',
      url: 'https://codeforces.com/contests/1',
      locked: true,
    });
  });

  it('follows a reschedule', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    const before = t.mock.host.items.list()[0]?.temporal;
    t.show([contest(1, 'Round (Div. 2)', SOON + 3600)]);
    await t.sync();
    expect(t.mock.host.items.list()).toHaveLength(1);
    expect(t.mock.host.items.list()[0]?.temporal).not.toEqual(before);
  });

  it('keeps what the person deleted deleted', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    await t.mock.host.items.delete(t.mock.host.items.list()[0]?.id as unknown as string);
    t.show([contest(1, 'Round (Div. 2)', SOON + 3600)]);
    await t.sync();
    expect(t.titles()).toEqual([]);
  });

  it('removes switched-off and cancelled contests, and brings them back', async () => {
    const t = host([contest(1, 'Round (Div. 2)'), contest(2, 'Round (Div. 4)')]);
    await t.sync();
    await t.mock.host.settings.set('div4', false);
    await t.sync();
    expect(t.titles()).toEqual(['Round (Div. 2)']);
    await t.mock.host.settings.set('div4', true);
    await t.sync();
    expect(t.titles()).toEqual(['Round (Div. 2)', 'Round (Div. 4)']);
    t.show([contest(2, 'Round (Div. 4)')]);
    await t.sync();
    expect(t.titles()).toEqual(['Round (Div. 4)']);
  });

  it('can have every division switched off', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    await t.mock.host.settings.set('div2', false);
    await t.sync();
    expect(t.titles()).toEqual([]);
  });

  it('changes nothing when Codeforces is broken or sends nothing', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    t.show(undefined as unknown as object[]);
    await expect(t.mock.host.commands.execute('usen.codeforces.sync')).rejects.toThrow();
    t.show([]);
    await t.sync();
    expect(t.titles()).toEqual(['Round (Div. 2)']);
  });

  it('clears the events an older version made', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.mock.host.grant('items.create');
    const old = (await t.mock.ctx.api.items.upsert('1', {
      title: 'Round (Div. 2)',
      semanticType: 'event',
      temporal: {
        shape: 'moment',
        at: time.fromEpochSeconds(SOON),
        zone: time.zone(),
      },
    })) as { id: string };
    await t.mock.ctx.api.storage.local.set('contests', { '1': { id: old.id } });
    await t.sync();
    const live = t.mock.host.items.list().filter((i) => i.deletedAt === undefined);
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ locked: true });
    expect(await t.mock.ctx.api.storage.local.get('contests')).toBeNull();
  });
});
