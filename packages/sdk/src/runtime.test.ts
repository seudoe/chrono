import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENVELOPE_VERSION } from '@kalends/protocol';
import { isKalendsError, withRetry, type KalendsError } from './errors.js';
import { createRpc, ENVELOPE } from './rpc.js';
import { runExtension, type WorkerScope } from './runtime.js';
import type { ExtensionContext, ExtensionModule } from './context.js';

interface Sent {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  cancel?: number;
}

function start(module: ExtensionModule) {
  const sent: Sent[] = [];
  const scope: WorkerScope = {
    postMessage: (m) => {
      const msg = m as Sent;
      sent.push(msg);
      // The host answers everything at once.
      if (msg.id !== undefined) {
        queueMicrotask(() => scope.onmessage?.({ data: { v: 1, id: msg.id, result: null } }));
      }
    },
    onmessage: null,
  };
  runExtension(module, scope);
  const host = (event: string, payload: unknown = {}) => {
    scope.onmessage?.({ data: { v: 1, event, payload } });
  };
  const methods = () => sent.map((s) => s.method);
  return { sent, host, methods };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const activation = {
  reason: 'onStartup',
  extension: { id: 'a.b', version: '1.2.3', mode: 'production', apiVersion: '1.0.0' },
  mount: { directoryId: 'dir' },
};

describe('worker runtime', () => {
  it('uses the protocol envelope', () => {
    expect(ENVELOPE).toBe(ENVELOPE_VERSION);
  });

  it('says ready, answers pings and hands activate a context', async () => {
    let ctx: ExtensionContext | undefined;
    const t = start({ activate: (c) => void (ctx = c) });
    t.host('host.ping');
    t.host('activate', activation);
    t.host('activate', { reason: 'again' });
    await settle();
    expect(t.methods()).toEqual(['lifecycle.ready', 'lifecycle.heartbeat']);
    expect(ctx?.extension.version).toBe('1.2.3');
    expect(ctx?.activationReason).toBe('onStartup');
    expect(ctx?.mount?.directoryId).toBe('dir');
  });

  it('holds commands, jobs and view messages until activate has finished', async () => {
    const seen: unknown[] = [];
    const t = start({
      activate: async ({ api }) => {
        await settle();
        api.commands.register('a.b.go', (x) => seen.push(['command', x]));
        api.scheduler.onJob('sync', ({ id }) => seen.push(['job', id]));
        api.views.onDidReceiveMessage('v', (m) => seen.push(['view', m]));
      },
    });
    t.host('activate', activation);
    t.host('command.run', { id: 'a.b.go', args: [7] });
    t.host('job.run', { id: 'sync' });
    t.host('view.message', { viewId: 'v', message: 'm' });
    expect(seen).toEqual([]);
    await settle();
    await settle();
    expect(seen).toEqual([
      ['command', 7],
      ['job', 'sync'],
      ['view', 'm'],
    ]);
    t.host('command.run', { id: 'a.b.unknown' });
    await settle();
    expect(t.methods()).toContain('log.warn');
  });

  it('keeps going when a listener throws, and passes events to the others', async () => {
    const seen: number[] = [];
    const t = start({
      activate: ({ api }) => {
        api.items.onDidChange(() => {
          throw new Error('mine');
        });
        api.items.onDidChange(({ cursor }) => seen.push(cursor));
      },
    });
    t.host('activate', activation);
    await settle();
    t.host('items.changed', { cursor: 4, items: [], removed: [] });
    t.host('constructor');
    await settle();
    expect(seen).toEqual([4]);
    expect(t.methods()).toContain('log.error');
  });

  it('tells the host when activate throws', async () => {
    const t = start({
      activate: () => {
        throw new Error('broken');
      },
    });
    t.host('activate', activation);
    await settle();
    expect(t.methods()).toContain('lifecycle.failed');
  });

  it('refuses an API major it does not know', async () => {
    const activate = vi.fn();
    const t = start({ activate });
    t.host('activate', { extension: { ...activation.extension, apiVersion: '2.0.0' } });
    await settle();
    expect(activate).not.toHaveBeenCalled();
  });

  it('deactivates once: user code first, then subscriptions in reverse', async () => {
    const order: string[] = [];
    const t = start({
      activate: ({ subscriptions }) => {
        subscriptions.push(
          { dispose: () => order.push('first') },
          { dispose: () => order.push('second') },
        );
      },
      deactivate: () => void order.push('deactivate'),
    });
    t.host('activate', activation);
    await settle();
    t.host('deactivate', { reason: 'idle' });
    await settle();
    expect(order).toEqual(['deactivate', 'second', 'first']);
  });
});

describe('rpc client', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('maps host errors to KalendsError with their data', async () => {
    const rpc = createRpc((m) => {
      const { id } = m as { id: number };
      queueMicrotask(() => {
        rpc.receive({
          v: 1,
          id,
          error: { code: 'RATE_LIMITED', message: 'slow', data: { retryAfterMs: 1 } },
        });
      });
    });
    let tries = 0;
    const failure = await withRetry(() => {
      tries++;
      return rpc.call('items.query');
    }).catch((e: unknown) => e);
    expect(isKalendsError(failure, 'RATE_LIMITED')).toBe(true);
    expect((failure as KalendsError).retryable).toBe(true);
    expect(tries).toBe(3);
  });

  it('recognises an error made by another copy of the SDK', () => {
    const other = Object.assign(new Error('gone'), { name: 'KalendsError', code: 'NOT_FOUND' });
    expect(isKalendsError(other, 'NOT_FOUND')).toBe(true);
    expect(isKalendsError(other, 'RATE_LIMITED')).toBe(false);
    expect(isKalendsError(new Error('gone'))).toBe(false);
  });

  it('cancels on abort and gives up after the deadline, telling the host both times', async () => {
    vi.useFakeTimers();
    const sent: Sent[] = [];
    const rpc = createRpc((m) => sent.push(m as Sent), 100);
    const controller = new AbortController();
    const aborted = rpc.call('items.query', {}, { signal: controller.signal });
    const checks = [
      expect(aborted).rejects.toMatchObject({ code: 'CANCELLED' }),
      expect(rpc.call('items.get')).rejects.toMatchObject({ code: 'NETWORK_TIMEOUT' }),
    ];
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.advanceTimersByTimeAsync(101);
    await Promise.all(checks);
    expect(sent.filter((s) => s.cancel !== undefined)).toHaveLength(2);
    await expect(rpc.call('items.get', {}, { signal: controller.signal })).rejects.toMatchObject({
      code: 'CANCELLED',
    });
  });

  it('keeps at most 64 calls in flight and never times out a question to the user', async () => {
    vi.useFakeTimers();
    const sent: Sent[] = [];
    const rpc = createRpc((m) => sent.push(m as Sent), 100);
    const asked = rpc.call('window.showInputBox');
    for (let i = 0; i < 69; i++) rpc.call('window.showQuickPick').catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(64);
    rpc.receive({ v: 1, id: 1, result: 'typed' });
    await expect(asked).resolves.toBe('typed');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(65);
  });

  it('reports arguments that cannot be sent', async () => {
    const rpc = createRpc(() => {
      throw new Error('DataCloneError');
    });
    await expect(rpc.call('storage.local.set')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});
