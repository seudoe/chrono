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

// kalends 0.1.0 types an item's id as `never`, so it is read through this.
const idOf = (item: { id: string } | undefined): string => item?.id ?? '';

let mock: Mock | undefined;
afterEach(async () => {
  await mock?.host.dispose();
});

/** A host whose contest list can be swapped between syncs. */
function host(first: object[]): {
  mock: Mock;
  show: (next: object[]) => void;
  sync: () => unknown;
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
  };
}

describe('codeforces', () => {
  it('reads the division from the name', () => {
    expect(kinds('Codeforces Round 1140 (Div. 3)')).toEqual(['div3']);
    expect(kinds('Codeforces Global Round 30 (Div. 1 + Div. 2)')).toEqual(['div1', 'div2']);
    expect(kinds('Educational Codeforces Round 197 (Rated for Div. 2)')).toEqual(['educational']);
    expect(kinds('Good Bye 2026')).toEqual(['other']);
  });

  it('adds each contest once, with a reminder, and follows a reschedule', async () => {
    const t = host([contest(1, 'Round (Div. 2)'), { ...contest(2, 'Old'), phase: 'FINISHED' }]);
    await t.sync();
    await t.sync();
    const [item, ...more] = t.mock.host.items.list();
    expect(more).toEqual([]);
    expect(item).toMatchObject({
      title: 'Round (Div. 2)',
      url: 'https://codeforces.com/contests/1',
    });
    expect(await t.mock.ctx.api.alerts.list(idOf(item))).toMatchObject([
      { trigger: { anchor: 'start', offset: '-PT30M' } },
    ]);

    t.show([contest(1, 'Round (Div. 2)', SOON + 3600)]);
    await t.sync();
    expect(t.mock.host.items.list()).toHaveLength(1);
    expect(t.mock.host.items.get(idOf(item))?.temporal).not.toEqual(item?.temporal);
  });

  it('keeps what the person deleted deleted, even after a reschedule', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    const id = idOf(t.mock.host.items.list()[0]);
    await t.mock.host.items.delete(id);
    t.show([contest(1, 'Round (Div. 2)', SOON + 3600)]);
    await t.sync();
    expect(t.mock.host.items.list()).toEqual([]);
    await expect(t.mock.ctx.api.items.restore([id])).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('does not rewrite an unchanged contest', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    await t.mock.ctx.api.items.delete([idOf(t.mock.host.items.list()[0])]);
    await t.sync();
    expect(t.mock.host.items.list()).toEqual([]);
  });

  it('removes switched-off and cancelled contests, and brings them back', async () => {
    const t = host([contest(1, 'Round (Div. 2)'), contest(2, 'Round (Div. 4)')]);
    const live = (): string[] =>
      t.mock.host.items
        .list()

        .map((i) => i.title)
        .sort();
    await t.sync();
    await t.mock.host.settings.set('div4', false);
    await t.sync();
    expect(live()).toEqual(['Round (Div. 2)']);
    await t.mock.host.settings.set('div4', true);
    await t.sync();
    expect(live()).toEqual(['Round (Div. 2)', 'Round (Div. 4)']);
    t.show([contest(2, 'Round (Div. 4)')]);
    await t.sync();
    expect(live()).toEqual(['Round (Div. 4)']);
  });

  it('changes nothing when Codeforces is broken', async () => {
    const t = host([contest(1, 'Round (Div. 2)')]);
    await t.sync();
    t.show(undefined as unknown as object[]);
    await expect(t.mock.host.commands.execute('usen.codeforces.sync')).rejects.toThrow();
    expect(t.mock.host.items.list()).toHaveLength(1);
  });
});
