import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockContext, type Mock, type MockOptions } from './index.js';

const manifest = {
  manifestVersion: 1,
  id: 'acme.surfaces',
  displayName: 'Surfaces',
  version: '1.0.0',
  description: 'Uses every surface.',
  engines: { kalends: '^1.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: {
    required: [
      'commands',
      'views.sidebar',
      'secrets',
      'storage',
      'auth.oauth',
      'network',
      'notifications.show',
      'scheduler.background',
      'ai.invoke',
    ],
  },
  network: { origins: ['https://api.example.com', 'https://auth.example.com'] },
  privacy: {
    transmits: ['https://api.example.com', 'https://auth.example.com'].map((origin) => ({
      origin,
      purpose: 'Testing',
      dataCategories: ['none'],
    })),
  },
  ui: ['ui/index.html'],
  contributes: {
    commands: [{ id: 'acme.surfaces.run', title: 'Run' }],
    activityBar: { id: 'acme', title: 'Acme' },
    views: [
      { id: 'acme.surfaces.panel', title: 'Panel', location: 'sidebar', entry: 'ui/index.html' },
    ],
    statusBar: [{ id: 'acme.surfaces.status' }],
    settings: {
      type: 'object',
      properties: { interval: { type: 'number', default: 60, title: 'Interval' } },
    },
    authProviders: [
      {
        id: 'example',
        label: 'Example',
        flow: 'device',
        clientId: 'public-client',
        deviceUrl: 'https://auth.example.com/device',
        tokenUrl: 'https://auth.example.com/token',
        scopes: ['read'],
      },
    ],
  },
};

let dir: string | undefined;
let mock: Mock;
const make = (options: MockOptions = {}): Mock => {
  mock = createMockContext({ manifest, ...options });
  return mock;
};
afterEach(async () => {
  await mock.host.dispose();
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('mock surfaces', () => {
  it('records status bar items, view messages and badges', async () => {
    const { ctx, host } = make();
    const got: unknown[] = [];
    await ctx.api.statusBar.update('acme.surfaces.status', { text: '3 due' });
    ctx.subscriptions.push(
      ctx.api.views.onDidReceiveMessage('acme.surfaces.panel', (m) => {
        got.push(m);
        void ctx.api.views.postMessage('acme.surfaces.panel', { echo: m });
      }),
    );
    await ctx.api.views.setBadge('acme.surfaces.panel', 4);
    await host.views.send('acme.surfaces.panel', { hello: 1 });
    expect(got).toEqual([{ hello: 1 }]);
    expect(host.views.messagesTo('acme.surfaces.panel')).toEqual([{ echo: { hello: 1 } }]);
    expect(host.views.badge('acme.surfaces.panel')).toBe(4);
    expect(host.statusBar.items()).toMatchObject([{ text: '3 due' }]);
  });

  it('keeps storage, secrets, settings and logs', async () => {
    const { ctx, host } = make({ settings: { interval: 30 } });
    expect(await ctx.api.settings.get('interval')).toBe(30);
    const changed: unknown[] = [];
    ctx.api.settings.onDidChange((e) => void changed.push(e));
    await host.settings.set('interval', 90);
    expect(changed).toEqual([{ key: 'interval', value: 90 }]);
    await expect(host.settings.set('nope', 1)).rejects.toThrow('not declared');

    await ctx.api.storage.local.set('a', { b: 1 });
    expect(await ctx.api.storage.local.get('a')).toEqual({ b: 1 });
    await ctx.api.secrets.set('token', 'abc');
    expect(await ctx.api.secrets.get('token')).toBe('abc');
    await ctx.api.secrets.delete('token');
    expect(await ctx.api.secrets.get('token')).toBeNull();
    ctx.api.log.info('hello');
    await host.idle();
    expect(host.logs).toContainEqual({ level: 'info', message: 'hello' });
  });

  it('delivers scheduled notifications when their time comes', async () => {
    const { ctx, host } = make({ clock: '2026-12-10T10:00:00Z' });
    await ctx.api.notifications.schedule({
      key: 'soon',
      title: 'Soon',
      body: 'It starts',
      at: '2026-12-10T10:30:00Z',
    });
    await host.scheduler.runDue();
    expect(host.notifications.shown).toEqual([]);
    await host.clock.advance('PT1H');
    await host.scheduler.runDue();
    expect(host.notifications.shown).toEqual([{ title: 'Soon', body: 'It starts' }]);
    expect(host.clock.now()).toBe('2026-12-10T11:00:00Z');
  });

  it('signs in with the device flow answered by network mocks', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kalends-mock-'));
    writeFileSync(
      join(dir, 'auth.json'),
      JSON.stringify([
        {
          url: 'https://auth.example.com/device',
          method: 'POST',
          body: {
            device_code: 'd',
            user_code: 'ABCD-1234',
            verification_uri: 'https://auth.example.com/activate',
            interval: 1,
            expires_in: 600,
          },
        },
        {
          url: 'https://auth.example.com/token',
          method: 'POST',
          body: { access_token: 't0k', token_type: 'bearer' },
        },
        { url: 'https://api.example.com/me', body: { name: 'sam' } },
      ]),
    );
    const { ctx, host } = make({ network: { mocks: dir } });
    host.answer('allow');
    const session = await ctx.api.auth.connect('example');
    expect(session).toBeTruthy();
    const response = await ctx.api.network.fetch('https://api.example.com/me', {
      auth: 'example',
    });
    expect(await response.json()).toEqual({ name: 'sam' });
    expect(host.network.requests.at(-1)?.headers.authorization).toBe('Bearer t0k');
  });

  it('answers AI calls from the test', async () => {
    const { ctx } = make({ ai: () => ({ text: 'ok' }) });
    expect(await ctx.api.ai.complete('hi')).toBe('ok');
  });

  it('explains a missing command handler', async () => {
    const { host } = make();
    await expect(host.commands.execute('acme.surfaces.run')).rejects.toThrow('inside activate');
    await expect(host.commands.execute('acme.surfaces.other')).rejects.toThrow('contributes');
    await expect(host.scheduler.runJob('none')).rejects.toThrow('No handler');
    await expect(host.clock.advance('soon')).rejects.toThrow('ISO 8601');
  });

  it('rejects a permission listed twice', () => {
    make();
    const doubled = { ...manifest, capabilities: { required: ['storage', 'storage'] } };
    expect(() => createMockContext({ manifest: doubled })).toThrow('listed twice');
  });

  it('does not report a saved upsert as missing when it cannot be read back', async () => {
    const { ctx, host } = createMockContext({
      manifest: {
        manifestVersion: 1,
        id: 'acme.writer',
        displayName: 'Writer',
        version: '1.0.0',
        description: 'Only creates.',
        engines: { kalends: '>=0.0.0', api: '^1.0.0' },
        main: 'dist/extension.js',
        platforms: ['desktop'],
        capabilities: { required: ['items.create'] },
        contributes: { mount: { displayName: 'Writer' } },
      },
    });
    const saved = await ctx.api.items.upsert('a', {
      title: 'Saved',
      semanticType: 'event',
      directoryId: ctx.mount?.directoryId ?? null,
      temporal: { shape: 'moment', at: '2026-12-12T14:00:00Z', zone: 'UTC' },
    } as never);
    expect((saved as { id: string }).id).toEqual(expect.any(String));
    expect(host.items.list().map((i) => i.title)).toContain('Saved');
    await host.dispose();
  });

  it('shows progress only while the task runs, even if it fails', async () => {
    make();
    const calls = (): unknown[] =>
      mock.host.rpcLog.filter((c) => c.method === 'window.progress').map((c) => c.params);
    await expect(
      mock.ctx.api.window.withProgress('Importing', async (report) => {
        report({ percent: 50 });
        await mock.host.idle();
        throw new Error('stopped');
      }),
    ).rejects.toThrow('stopped');
    expect(calls()).toEqual([
      expect.objectContaining({ title: 'Importing' }),
      expect.objectContaining({ percent: 50 }),
      expect.objectContaining({ done: true }),
    ]);
  });
});
