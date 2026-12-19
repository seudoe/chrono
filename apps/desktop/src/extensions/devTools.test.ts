import type { TransportRequest } from '@synqroy/host/network';
import { describe, expect, it, vi } from 'vitest';
import { DevTools } from './devTools.js';

const request = (url: string): TransportRequest =>
  ({
    url: new URL(url),
    method: 'GET',
    headers: {},
    signal: new AbortController().signal,
  }) as unknown as TransportRequest;

const real = vi.fn(() => Promise.resolve({ status: 204, headers: {}, body: new Uint8Array() }));

describe('DevTools', () => {
  it('keeps new entries, shortens details and drops the oldest', () => {
    const dev = new DevTools(() => 1);
    for (let i = 0; i < 600; i++) {
      dev.add({ kind: 'log', extensionId: 'a.b', method: 'info', outcome: 'ok', detail: i });
    }
    dev.add({
      kind: 'log',
      extensionId: 'a.b',
      method: 'info',
      outcome: 'ok',
      detail: 'x'.repeat(5000),
    });
    expect(dev.state(0).entries).toHaveLength(500);
    expect(dev.state(600).entries).toHaveLength(1);
    expect(dev.state(600).entries[0]?.detail).toHaveLength(2000);
    dev.clear();
    expect(dev.state(0).entries).toEqual([]);
  });

  it('warns about a call in a tight loop, not about the same calls spread out', () => {
    let now = 0;
    const dev = new DevTools(() => now);
    const call = (): void => {
      dev.add({ kind: 'call', extensionId: 'a.b', method: 'items.create', outcome: 'ok' });
    };
    for (let i = 0; i < 40; i++, now += 100) call();
    expect(dev.state(0).warnings).toEqual([]);
    for (let i = 0; i < 25; i++) call();
    expect(dev.state(0).warnings).toEqual([expect.stringContaining('items.create')]);
  });

  it('answers from mocks, goes offline, and otherwise uses the real network', async () => {
    const dev = new DevTools();
    const send = dev.transport(real);
    const lookup = dev.resolver(() => Promise.resolve(['10.0.0.1']));
    expect((await send(request('https://api.test/x'))).status).toBe(204);

    dev.setNetwork({ mocks: [{ url: 'https://api.test/*', status: 201 }] });
    expect((await send(request('https://api.test/x'))).status).toBe(201);
    expect(await lookup('api.test')).not.toEqual(['10.0.0.1']);
    expect(await lookup('other.test')).toEqual(['10.0.0.1']);
    expect(dev.state(0).network).toEqual({ offline: false, delayMs: 0, mocks: 1 });

    dev.setNetwork({ offline: true, delayMs: 5 });
    await expect(send(request('https://api.test/x'))).rejects.toThrow('offline');
    dev.setNetwork({ offline: false, mocks: null });
    expect((await send(request('https://api.test/x'))).status).toBe(204);
  });
});
