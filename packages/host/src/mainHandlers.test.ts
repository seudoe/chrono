import { describe, expect, it, vi } from 'vitest';
import { ok } from '@kalends/core';
import { mainHandlers, type MainHandlerDeps } from './mainHandlers.js';
import type { HandlerCtx } from './router.js';

const ctx = {
  conn: { extensionId: 'a.b', kind: 'worker', connId: 'w1' },
  state: { status: 'active', approved: new Set(['secrets']), dev: false, proposals: new Set() },
  signal: new AbortController().signal,
} as unknown as HandlerCtx;

function make(over: Partial<MainHandlerDeps> = {}) {
  const vault = new Map<string, string>();
  const deps: MainHandlerDeps = {
    network: { fetch: vi.fn(() => Promise.resolve(ok({} as never))) },
    caller: () => ({ approvedOrigins: ['https://x.test'], dev: false }),
    admin: (op, raw) => {
      const a = raw as { id: string; key: string; blob?: string };
      const k = `${a.id}/${a.key}`;
      if (op === 'secretPut') vault.set(k, a.blob ?? '');
      if (op === 'secretDelete') vault.delete(k);
      return Promise.resolve({ ok: true, value: vault.get(k) ?? null });
    },
    cipher: {
      available: () => Promise.resolve(true),
      encrypt: (s) => Promise.resolve(Buffer.from(`enc:${Buffer.from(s).toString('hex')}`)),
      decrypt: (b) => Promise.resolve(Buffer.from(b.toString().slice(4), 'hex').toString()),
    },
    notify: vi.fn(),
    log: vi.fn(),
    environment: () => ({ platform: 't' }),
    ...over,
  };
  return { deps, vault, h: mainHandlers(deps) };
}

describe('mainHandlers', () => {
  it('stores secrets encrypted, under the caller id only', async () => {
    const { h, vault } = make();
    await h['secrets.set']?.({ key: 'token', value: 'abc123' }, ctx);
    expect([...vault.keys()]).toEqual(['a.b/token']);
    expect(Buffer.from(vault.get('a.b/token') ?? '', 'base64').toString()).not.toBe('abc123');
    expect(await h['secrets.get']?.({ key: 'token' }, ctx)).toEqual({ ok: true, value: 'abc123' });
    await h['secrets.delete']?.({ key: 'token' }, ctx);
    expect(await h['secrets.get']?.({ key: 'token' }, ctx)).toEqual({ ok: true, value: null });
  });
  it('refuses to keep a secret without secure storage', async () => {
    const { h, vault } = make({
      cipher: {
        available: () => Promise.resolve(false),
        encrypt: () => Promise.resolve(Buffer.alloc(0)),
        decrypt: () => Promise.resolve(''),
      },
    });
    expect((await h['secrets.set']?.({ key: 'k', value: 'v' }, ctx))?.ok).toBe(false);
    expect(vault.size).toBe(0);
  });
  it('takes approved origins from the installation, never from the request', async () => {
    const { h, deps } = make();
    await h['network.fetch']?.({ url: 'https://x.test/', approvedOrigins: ['https://evil'] }, ctx);
    expect(vi.mocked(deps.network.fetch).mock.calls[0]?.[0]).toMatchObject({
      extensionId: 'a.b',
      approvedOrigins: ['https://x.test'],
    });
  });
});

describe('@security sign-in tokens', () => {
  it('cannot be read, written or deleted through secrets.*', async () => {
    const seen: string[] = [];
    const handlers = mainHandlers({
      admin: (op: string) => {
        seen.push(op);
        return Promise.resolve({ ok: true as const, value: null });
      },
      cipher: { available: () => Promise.resolve(true) },
    } as unknown as MainHandlerDeps);
    const ctx = { conn: { extensionId: 'a.b' } } as never;
    for (const method of ['secrets.get', 'secrets.set', 'secrets.delete']) {
      const r = await handlers[method]?.({ key: '__auth__:github', value: 'x' }, ctx);
      expect(r?.ok).toBe(false);
    }
    expect(seen).toEqual([]);
  });
});
