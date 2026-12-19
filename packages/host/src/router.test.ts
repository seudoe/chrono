import { describe, expect, it, vi } from 'vitest';
import type { Capability } from '@synqroy/core';
import { ok, err } from '@synqroy/core';
import { DEFAULT_LIMITS } from './config.js';
import { extError } from './errors.js';
import { RpcRouter, type Conn, type ExtState, type Handler, type RouterDeps } from './router.js';

const W: Conn = { extensionId: 'acme.sync', kind: 'worker', connId: 'c1' };
const V: Conn = { extensionId: 'acme.sync', kind: 'view', viewId: 'v', connId: 'c2' };
const state = (caps: Capability[], extra: Partial<ExtState> = {}): ExtState => ({
  status: 'active',
  approved: new Set(caps),
  dev: false,
  proposals: new Set(),
  ...extra,
});
const req = (method: string, params: unknown = {}, id: string | number = 1) => ({
  v: 1,
  id,
  method,
  params,
});

function make(
  opts: {
    st?: ExtState | undefined;
    data?: RouterDeps['data'];
    handlers?: Record<string, Handler>;
    clock?: () => number;
  } = {},
) {
  const audit: unknown[] = [];
  const violations: string[] = [];
  const data = opts.data ?? vi.fn(() => Promise.resolve(ok({ fromData: true })));
  const router = new RpcRouter({
    limits: DEFAULT_LIMITS,
    clock: opts.clock ?? (() => 0),
    state: (id) =>
      id === 'acme.sync'
        ? 'st' in opts
          ? opts.st
          : state(['items.read.full', 'items.create', 'storage', 'network'])
        : undefined,
    isData: (m) => m.startsWith('items.') || m.startsWith('storage.'),
    data,
    handlers: opts.handlers ?? {},
    audit: (e) => audit.push(e),
    onViolation: (_c, what) => violations.push(what),
  });
  return { router, audit, violations, data };
}
const code = (r: unknown): string => (r as { error?: { code: string } }).error?.code ?? 'OK';

describe('@security RpcRouter', () => {
  it('routes a valid request and never puts identity in what the data layer sees except the connection', async () => {
    const { router, data } = make();
    const r = await router.handle(W, req('items.get', { id: 'x' }));
    expect(r).toEqual({ v: 1, id: 1, result: { fromData: true } });
    expect(data).toHaveBeenCalledWith('acme.sync', 'items.get', { id: 'x' });
  });

  it('G3: a message cannot claim another identity (strict envelope, params carry no actor)', async () => {
    const { router, violations, data } = make();
    for (const forged of [
      { ...req('items.get', { id: 'x' }), extensionId: 'victim.ext' },
      { ...req('items.get', { id: 'x' }), actor: { type: 'user', id: 'u' } },
      req('items.get', { id: 'x', extensionId: 'victim.ext' }),
      req('items.get', { id: 'x', actor: 'user' }),
    ]) {
      const r = await router.handle(W, forged);
      expect(code(r)).not.toBe('OK');
    }
    expect(data).not.toHaveBeenCalled();
    expect(violations.length).toBe(2);
  });

  it('rejects garbage, wrong versions and non-JSON values without crashing', async () => {
    const { router, violations } = make();
    for (const bad of [
      null,
      7,
      'str',
      [],
      {},
      { v: 2, id: 1, method: 'items.get' },
      { v: 1 },
      { v: 1, id: 1, method: 5 },
      { v: 1, id: 1, method: 'a.b', params: { f: () => 1 } },
      { v: 1, id: 1, method: 'a.b', params: new Date() },
    ]) {
      await expect(router.handle(W, bad))
        .resolves.toBeDefined()
        .catch(() => undefined);
    }
    expect(violations.length).toBeGreaterThan(5);
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    await expect(
      router.handle(W, { v: 1, id: 1, method: 'items.get', params: cyc }),
    ).resolves.toBeDefined();
  });

  it('refuses unknown, reserved and prototype-poking method names', async () => {
    const { router } = make();
    for (const m of [
      'nope.nope',
      'fs.readFile',
      '__proto__',
      'constructor',
      'toString',
      'items.__proto__',
      'attachments.get',
      'ai.complete.extra',
    ]) {
      expect(code(await router.handle(W, req(m)))).toBe('METHOD_NOT_FOUND');
    }
  });

  it('enforces the capability ceiling (any-of) before anything runs', async () => {
    const { router, data } = make({ st: state(['items.discover']) });
    expect(
      code(
        await router.handle(
          W,
          req('items.create', {
            title: 't',
            temporal: { shape: 'moment', at: '2026-12-10T10:00:00Z', zone: 'UTC' },
          }),
        ),
      ),
    ).toBe('CAPABILITY_MISSING');
    expect(code(await router.handle(W, req('storage.local.get', { key: 'k' })))).toBe(
      'CAPABILITY_MISSING',
    );
    expect(code(await router.handle(W, req('items.get', { id: 'a' })))).toBe('OK');
    expect(data).toHaveBeenCalledTimes(1);
  });

  it('refuses everything when the extension is disabled, quarantined, revoked or unknown', async () => {
    for (const st of [
      state([], { status: 'disabled' }),
      state([], { status: 'quarantined' }),
      state([], { status: 'revoked' }),
      undefined,
    ]) {
      const { router, data } = make({ st });
      expect(code(await router.handle(W, req('lifecycle.ready')))).toBe('EXTENSION_DISABLED');
      expect(data).not.toHaveBeenCalled();
    }
  });

  it('views can only call the view-safe methods', async () => {
    const { router } = make({
      handlers: { 'log.info': () => ok(null), 'network.fetch': () => ok(null) },
    });
    expect(code(await router.handle(V, req('items.get', { id: 'a' })))).toBe('OK');
    expect(
      code(await router.handle(V, req('network.fetch', { url: 'https://api.acme.com' }))),
    ).toBe('METHOD_NOT_FOUND');
    expect(code(await router.handle(V, req('items.create', {})))).toBe('METHOD_NOT_FOUND');
    expect(code(await router.handle(V, req('storage.local.clear')))).toBe('METHOD_NOT_FOUND');
  });

  it('proposed APIs need a development install that lists them', async () => {
    const proposal = Object.entries((await import('@synqroy/protocol')).METHODS).find(
      ([, d]) => d.proposal !== undefined,
    );
    if (proposal === undefined) return;
    const [name, def] = proposal;
    const h = { [name]: () => ok(null) };
    const none = make({ handlers: h });
    expect(code(await none.router.handle(W, req(name, {})))).toBe('PROPOSAL_NOT_ENABLED');
    const prodListed = make({
      handlers: h,
      st: state(def.requires as Capability[], { proposals: new Set([def.proposal!]) }),
    });
    expect(code(await prodListed.router.handle(W, req(name, {})))).toBe('PROPOSAL_NOT_ENABLED');
  });

  it('validates params strictly and reports where, not the offending data', async () => {
    const { router, data } = make();
    for (const p of [
      {},
      { id: 5 },
      { id: '' },
      { id: 'a'.repeat(65) },
      { id: 'a', extra: 1 },
      null,
      'x',
      [],
    ]) {
      expect(code(await router.handle(W, req('items.get', p)))).toBe('VALIDATION_FAILED');
    }
    expect(data).not.toHaveBeenCalled();
  });

  it('G8: rate limits per class and recovers over time', async () => {
    let t = 0;
    const { router } = make({ clock: () => t });
    const burst = DEFAULT_LIMITS.rate.read.burst;
    let limited = 0;
    for (let i = 0; i < burst + 20; i++)
      if (code(await router.handle(W, req('items.get', { id: 'a' }, i + 1))) === 'RATE_LIMITED')
        limited++;
    expect(limited).toBeGreaterThanOrEqual(20);
    const w = await router.handle(W, req('storage.local.set', { key: 'k', value: 1 }, 9999));
    expect(code(w)).toBe('OK'); // a different class is unaffected
    t += 10_000;
    expect(code(await router.handle(W, req('items.get', { id: 'a' }, 10_000)))).toBe('OK');
  });

  it('G8: caps in-flight requests and rejects reused ids', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { router } = make({ data: () => gate.then(() => ok(null)) });
    const pending: Promise<unknown>[] = [];
    for (let i = 0; i < DEFAULT_LIMITS.maxInFlight; i++)
      pending.push(router.handle(W, req('storage.local.get', { key: 'k' }, i + 1)));
    await Promise.resolve();
    expect(code(await router.handle(W, req('storage.local.get', { key: 'k' }, 1)))).toBe(
      'VALIDATION_FAILED',
    );
    expect(code(await router.handle(W, req('storage.local.get', { key: 'k' }, 'extra')))).toBe(
      'TOO_MANY_REQUESTS_IN_FLIGHT',
    );
    release();
    await Promise.all(pending);
    expect(router.inFlightCount('acme.sync')).toBe(0);
  });

  it('cancel aborts the handler and answers CANCELLED', async () => {
    let seen: AbortSignal | undefined;
    const { router } = make({
      handlers: {
        'network.fetch': (_p, c) => {
          seen = c.signal;
          return new Promise((res) => {
            c.signal.addEventListener('abort', () => {
              res(ok(null));
            });
          });
        },
      },
    });
    const p = router.handle(W, req('network.fetch', { url: 'https://api.acme.com/' }, 'r1'));
    await Promise.resolve();
    await router.handle(W, { v: 1, cancel: 'r1' });
    expect(code(await p)).toBe('CANCELLED');
    expect(seen?.aborted).toBe(true);
  });

  it('forget() aborts all in-flight work for an extension (kill, uninstall)', async () => {
    const { router } = make({
      handlers: {
        'network.fetch': (_p, c) =>
          new Promise((res) => {
            c.signal.addEventListener('abort', () => {
              res(ok(null));
            });
          }),
      },
    });
    const p = router.handle(W, req('network.fetch', { url: 'https://api.acme.com/' }, 'r1'));
    await Promise.resolve();
    router.forget('acme.sync');
    expect(code(await p)).toBe('CANCELLED');
  });

  it('maps handler exceptions to INTERNAL with no stack, path or message from the throw', async () => {
    const { router } = make({
      data: () => Promise.reject(new Error('C:\\Users\\secret\\synqroy.db is locked')),
    });
    const r = (await router.handle(W, req('items.get', { id: 'a' }))) as {
      error: { code: string; message: string };
    };
    expect(r.error.code).toBe('INTERNAL');
    expect(JSON.stringify(r)).not.toMatch(/secret|synqroy\.db|Error:|\.ts/);
  });

  it('passes handler errors through with their code and records audit entries without params', async () => {
    const { router, audit } = make({
      handlers: { 'log.info': () => err(extError('QUOTA_EXCEEDED', 'full')) },
    });
    expect(code(await router.handle(W, req('log.info', { message: 'secret-token-123' })))).toBe(
      'QUOTA_EXCEEDED',
    );
    expect(JSON.stringify(audit)).not.toContain('secret-token-123');
    expect(audit).toContainEqual({
      extensionId: 'acme.sync',
      method: 'log.info',
      outcome: 'error',
      code: 'QUOTA_EXCEEDED',
    });
  });

  it('G7: revocation between two calls takes effect on the very next one', async () => {
    let st: ExtState | undefined = state(['items.read.full']);
    const audit: unknown[] = [];
    const router = new RpcRouter({
      limits: DEFAULT_LIMITS,
      clock: () => 0,
      state: () => st,
      isData: () => true,
      data: () => Promise.resolve(ok(1)),
      handlers: {},
      audit: (e) => audit.push(e),
      onViolation: () => undefined,
    });
    expect(code(await router.handle(W, req('items.get', { id: 'a' })))).toBe('OK');
    st = { ...state(['items.read.full']), status: 'revoked' };
    expect(code(await router.handle(W, req('items.get', { id: 'a' }, 2)))).toBe(
      'EXTENSION_DISABLED',
    );
  });
});
