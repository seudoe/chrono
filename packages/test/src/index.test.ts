import type { ExtensionContext } from '@kalends/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockContext, type Mock, type MockOptions } from './index.js';

const manifest = {
  manifestVersion: 1,
  id: 'acme.contests',
  displayName: 'Contests',
  version: '1.0.0',
  description: 'Adds contests to your calendar.',
  engines: { kalends: '^1.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: {
    required: ['items.create', 'items.update', 'items.read.full', 'network', 'commands'],
    optional: ['notifications.show', 'scheduler.background'],
  },
  network: { origins: ['https://contests.example.com'] },
  privacy: {
    transmits: [
      {
        origin: 'https://contests.example.com',
        purpose: 'List contests',
        dataCategories: ['none'],
      },
    ],
  },
  activationEvents: ['onCommand:acme.contests.sync'],
  contributes: {
    commands: [{ id: 'acme.contests.sync', title: 'Sync contests' }],
    mount: { displayName: 'Contests' },
    jobs: [{ id: 'poll', every: 'PT1H' }],
  },
};

const mocks = [
  { url: 'https://contests.example.com/list*', body: [{ id: 'r1', name: 'Round 1' }] },
];

async function activate(ctx: ExtensionContext): Promise<void> {
  const sync = async (): Promise<void> => {
    const response = await ctx.api.network.fetch('https://contests.example.com/list');
    const rounds = (await response.json()) as { id: string; name: string }[];
    for (const r of rounds) {
      await ctx.api.items.upsert(r.id, {
        title: r.name,
        managed: true,
        semanticType: 'event',
        temporal: { shape: 'moment', at: '2026-12-12T14:00:00Z', zone: 'UTC' },
        directoryId: ctx.mount?.directoryId ?? null,
      } as never);
    }
    await ctx.api.notifications.show({
      title: 'Contests synced',
      body: String(rounds.length),
    });
  };
  ctx.subscriptions.push(ctx.api.commands.register('acme.contests.sync', sync));
  ctx.subscriptions.push(ctx.api.scheduler.onJob('poll', sync));
  await Promise.resolve();
}

let mock: Mock;
const make = async (options: MockOptions = {}): Promise<Mock> => {
  mock = createMockContext({
    manifest,
    network: { mocks },
    clock: '2026-12-10T10:00:00Z',
    ...options,
  });
  await activate(mock.ctx);
  await mock.host.idle();
  return mock;
};
afterEach(async () => {
  await mock.host.dispose();
});

describe('the mock host', () => {
  it('holds provided events, and refuses them without the permission', async () => {
    const withIt = {
      ...manifest,
      capabilities: {
        ...manifest.capabilities,
        required: [...manifest.capabilities.required, 'items.provide'],
      },
    };
    const { host, ctx } = await make({ manifest: withIt });
    const diwali = {
      id: 'diwali-2027',
      title: 'Diwali',
      temporal: { shape: 'moment' as const, at: '2027-10-29T00:00:00Z', zone: 'UTC' },
    };
    await expect(ctx.api.provided.set('holidays', [diwali])).resolves.toMatchObject({ added: 1 });
    await expect(ctx.api.provided.set('holidays', [])).resolves.toMatchObject({
      keptPrevious: true,
    });
    expect(host.items.list({ directory: 'Contests' })).toMatchObject([
      { title: 'Diwali', locked: true, syncMode: 'subscription' },
    ]);
    await host.revoke('items.provide');
    await expect(ctx.api.provided.set('holidays', [diwali])).rejects.toMatchObject({
      code: 'CAPABILITY_MISSING',
    });
  });

  it('runs a command against the real rules', async () => {
    const { host } = await make();
    await host.commands.execute('acme.contests.sync');
    await host.commands.execute('acme.contests.sync');
    expect(host.items.list({ managedBy: 'self' }).map((i) => i.title)).toEqual(['Round 1']);
    expect(host.items.list({ directory: 'Contests' })).toHaveLength(1);
    expect(host.notifications.shown[0]).toMatchObject({ title: 'Contests synced' });
    expect(host.network.requests.map((r) => r.url)).toContain('https://contests.example.com/list');
  });

  it('runs due jobs when the clock moves', async () => {
    const { host } = await make();
    expect(await host.scheduler.runDue()).toEqual([]);
    await host.clock.advance('PT2H');
    expect(await host.scheduler.runDue()).toEqual(['poll']);
    expect(host.items.list()).toHaveLength(1);
  });

  it('refuses what was not approved, with the app’s error codes', async () => {
    const { host, ctx } = await make();
    await host.revoke('network');
    await expect(host.commands.execute('acme.contests.sync')).rejects.toMatchObject({
      code: 'CAPABILITY_MISSING',
    });
    await host.grant('network');
    await expect(ctx.api.network.fetch('https://elsewhere.example.com/')).rejects.toMatchObject({
      code: 'NETWORK_ORIGIN_DENIED',
    });
    expect(host.rpcLog.at(-1)).toMatchObject({
      method: 'network.fetch',
      code: 'NETWORK_ORIGIN_DENIED',
    });
  });

  it('shows only the folders the person gave access to', async () => {
    const fixture = {
      directories: ['Career', 'Private'],
      items: [
        {
          title: 'Interview',
          directory: 'Career',
          temporal: { shape: 'moment', at: '2026-12-11T09:00:00Z', zone: 'UTC' },
        },
        {
          title: 'Diary',
          directory: 'Private',
          temporal: { shape: 'moment', at: '2026-12-11T09:00:00Z', zone: 'UTC' },
        },
      ],
    };
    const { ctx, host } = await make({
      fixture,
      grants: [{ directory: 'Career', level: 'read_full' }],
    });
    const page = await ctx.api.items.query({});
    expect(page.items.map((i) => (i as { title?: string }).title)).toEqual(['Interview']);
    expect(host.directories.list().map((d) => d.path)).toContain('Private');
  });

  it('can make the next call fail', async () => {
    const { host } = await make();
    host.failNext('items.upsert', 'RATE_LIMITED');
    await expect(host.commands.execute('acme.contests.sync')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await host.commands.execute('acme.contests.sync');
  });

  it('answers permission questions as told', async () => {
    const { ctx, host } = await make({ capabilities: ['commands'] });
    expect(await ctx.api.permissions.request('notifications.show', 'To tell you')).toBe(false);
    host.answer('allow');
    expect(await ctx.api.permissions.request('notifications.show', 'To tell you')).toBe(true);
  });
});
