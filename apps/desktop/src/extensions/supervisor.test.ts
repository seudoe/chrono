import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ok } from '@kalends/core';
import { DEFAULT_LIMITS } from '@kalends/host/config';
import { RpcRouter, type ExtState } from '@kalends/host/router';
import { HostSupervisor, type HostLike } from '@kalends/app/extensions/supervisor';

class FakeHost implements HostLike {
  posted: unknown[] = [];
  destroyed = false;
  private msg: ((m: unknown) => void)[] = [];
  private close: ((r: 'closed' | 'crashed' | 'unresponsive') => void)[] = [];
  constructor(readonly id: string) {}
  pid(): number {
    return 100;
  }
  post(m: unknown): void {
    this.posted.push(m);
  }
  onMessage(cb: (m: unknown) => void): void {
    this.msg.push(cb);
  }
  onClosed(cb: (r: 'closed' | 'crashed' | 'unresponsive') => void): void {
    this.close.push(cb);
  }
  destroy(): void {
    this.destroyed = true;
  }
  // test controls
  fromWorker(m: unknown): void {
    for (const h of this.msg) h(m);
  }
  die(r: 'closed' | 'crashed' | 'unresponsive'): void {
    for (const h of this.close) h(r);
  }
}

let now = 0;
let hosts: Record<string, FakeHost[]>;
let crashes: Record<string, number[]>;
let quarantined: string[];
let runnable: Set<string>;
let mem: number | undefined;
let sup: HostSupervisor;
let router: RpcRouter;
const logs: string[] = [];
const lastHost = (id: string): FakeHost => {
  const h = hosts[id]?.at(-1);
  if (h === undefined) throw new Error('no host');
  return h;
};
const ready = (id: string): void => {
  lastHost(id).fromWorker({ v: 1, id: 'r', method: 'lifecycle.ready', params: {} });
};

beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
  hosts = {};
  crashes = {};
  quarantined = [];
  runnable = new Set(['a.one', 'b.two', 'c.three', 'd.four', 'e.five']);
  mem = undefined;
  const state: ExtState = {
    status: 'active',
    approved: new Set(),
    dev: false,
    proposals: new Set(),
  };
  sup = new HostSupervisor({
    limits: DEFAULT_LIMITS,
    clock: () => now,
    createHost: (id) => {
      const h = new FakeHost(id);
      (hosts[id] ??= []).push(h);
      return h;
    },
    isRunnable: (id) => runnable.has(id),
    recordCrash: (id, at) => {
      const l = (crashes[id] ??= []).filter((t) => at - t < DEFAULT_LIMITS.quarantineWindowMs);
      l.push(at);
      crashes[id] = l;
      return l;
    },
    quarantine: (id) => {
      quarantined.push(id);
      runnable.delete(id);
    },
    memoryOf: () => mem,
    log: (id, lvl, msg) => logs.push(`${id} ${lvl} ${msg}`),
  });
  router = new RpcRouter({
    limits: DEFAULT_LIMITS,
    clock: () => now,
    state: () => state,
    isData: () => false,
    data: () => Promise.resolve(ok(null)),
    handlers: sup.handlers(),
    audit: () => undefined,
    onViolation: () => undefined,
  });
  sup.attach(router);
});
afterEach(() => {
  sup.shutdown();
  vi.useRealTimers();
});

const advance = async (ms: number): Promise<void> => {
  now += ms;
  await vi.advanceTimersByTimeAsync(ms);
};

describe('HostSupervisor', () => {
  it('activates once the worker says ready, and reuses the running host', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await expect(p).resolves.toEqual({ ok: true });
    expect(sup.isActive('a.one')).toBe(true);
    await expect(sup.activate('a.one')).resolves.toEqual({ ok: true });
    expect(hosts['a.one']?.length).toBe(1);
    expect(lastHost('a.one').posted[0]).toMatchObject({ id: 'r', result: null });
  });

  it('refuses to start an extension that is not runnable', async () => {
    runnable.delete('a.one');
    await expect(sup.activate('a.one')).resolves.toEqual({ ok: false, reason: 'not_active' });
    expect(hosts['a.one']).toBeUndefined();
  });

  it('kills a host that never becomes ready and counts a crash', async () => {
    const p = sup.activate('a.one');
    await advance(DEFAULT_LIMITS.activateTimeoutMs + 1);
    await expect(p).resolves.toEqual({ ok: false, reason: 'crashed' });
    expect(lastHost('a.one').destroyed).toBe(true);
    expect(crashes['a.one']?.length).toBe(1);
    expect(sup.isActive('a.one')).toBe(false);
  });

  it('quarantines after 3 crashes in the window, but not when they are spread out', async () => {
    for (let i = 0; i < 2; i++) {
      const p = sup.activate('a.one');
      await Promise.resolve();
      ready('a.one');
      await p;
      lastHost('a.one').die('crashed');
      await advance(DEFAULT_LIMITS.quarantineWindowMs); // spread out: each falls out of the window
    }
    expect(quarantined).toEqual([]);
    const crashBurst = async (): Promise<void> => {
      const p = sup.activate('b.two');
      await Promise.resolve();
      ready('b.two');
      await p;
      lastHost('b.two').die('crashed');
      await advance(1000);
    };
    await crashBurst();
    await crashBurst();
    expect(quarantined).toEqual([]);
    await crashBurst();
    expect(quarantined).toEqual(['b.two']);
    await expect(sup.activate('b.two')).resolves.toEqual({ ok: false, reason: 'not_active' });
  });

  it('a clean close or our own stop is not a crash', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await p;
    sup.stop('a.one');
    expect(crashes['a.one']).toBeUndefined();
    const q = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await q;
    lastHost('a.one').die('closed');
    expect(crashes['a.one']).toBeUndefined();
  });

  it('kills a host whose heartbeat stops, and keeps one that beats', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await p;
    const q = sup.activate('b.two');
    await Promise.resolve();
    ready('b.two');
    await q;
    for (let i = 0; i < 4; i++) {
      await advance(DEFAULT_LIMITS.heartbeatEveryMs);
      lastHost('b.two').fromWorker({
        v: 1,
        id: `h${String(i)}`,
        method: 'lifecycle.heartbeat',
        params: {},
      });
      await Promise.resolve();
    }
    await advance(DEFAULT_LIMITS.heartbeatEveryMs);
    expect(sup.isActive('a.one')).toBe(false);
    expect(crashes['a.one']?.length).toBe(1);
    expect(sup.isActive('b.two')).toBe(true);
  });

  it('shuts an idle host down without counting it as a crash', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await p;
    const beat = setInterval(() => {
      lastHost('a.one').fromWorker({
        v: 1,
        id: String(Math.random()),
        method: 'lifecycle.heartbeat',
        params: {},
      });
    }, 1000);
    await advance(DEFAULT_LIMITS.idleShutdownMs + DEFAULT_LIMITS.heartbeatEveryMs * 2);
    clearInterval(beat);
    expect(sup.isActive('a.one')).toBe(false);
    expect(lastHost('a.one').destroyed).toBe(true);
    expect(crashes['a.one']).toBeUndefined();
  });

  it('kills a host over the memory limit', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await p;
    mem = DEFAULT_LIMITS.memoryKillBytes + 1;
    sup.tick();
    expect(sup.isActive('a.one')).toBe(false);
    expect(crashes['a.one']?.length).toBe(1);
    expect(logs.some((l) => l.includes('too much memory'))).toBe(true);
  });

  it('caps concurrent hosts: evicts the least recently used idle one, then queues when none is idle', async () => {
    const ids = ['a.one', 'b.two', 'c.three', 'd.four'];
    for (const id of ids) {
      const p = sup.activate(id);
      await Promise.resolve();
      ready(id);
      await p;
      await advance(10);
    }
    expect(sup.activeIds().length).toBe(4);
    const p = sup.activate('e.five');
    await Promise.resolve();
    ready('e.five');
    await expect(p).resolves.toEqual({ ok: true });
    expect(sup.activeIds().length).toBe(4);
    expect(sup.isActive('a.one')).toBe(false); // the oldest idle one made room
    expect(crashes['a.one']).toBeUndefined();
  });

  it('delivers events only to running hosts', async () => {
    expect(sup.send('a.one', 'items.changed', {})).toBe(false);
    const p = sup.activate('a.one');
    await Promise.resolve();
    ready('a.one');
    await p;
    expect(sup.send('a.one', 'items.changed', { cursor: 5 })).toBe(true);
    expect(lastHost('a.one').posted.at(-1)).toEqual({
      v: 1,
      event: 'items.changed',
      payload: { cursor: 5 },
    });
  });

  it('a worker cannot ready/heartbeat on behalf of another extension (identity is the port)', async () => {
    const p = sup.activate('a.one');
    await Promise.resolve();
    // b.two's worker sends ready: it only touches b.two (which is not running), never a.one.
    const q = sup.activate('b.two');
    await Promise.resolve();
    lastHost('b.two').fromWorker({
      v: 1,
      id: 'r',
      method: 'lifecycle.ready',
      params: { extensionId: 'a.one' },
    });
    await Promise.resolve();
    expect(sup.stateOf('a.one')).toBe('starting');
    ready('a.one');
    ready('b.two');
    await Promise.all([p, q]);
  });

  it('swallows notices from the bootstrap page: no violation, no reply', async () => {
    const handle = vi.spyOn(router, 'handle');
    const p = sup.activate('a.one');
    await Promise.resolve();
    lastHost('a.one').fromWorker({ v: 1, event: 'host.started', payload: {} });
    lastHost('a.one').fromWorker({ v: 1, event: 'host.workerError', payload: { message: 'x' } });
    expect(handle).not.toHaveBeenCalled();
    expect(lastHost('a.one').posted).toEqual([]);
    ready('a.one');
    await p;
  });
});

describe('sleep and wake', () => {
  it('does not count time asleep as a missed heartbeat', async () => {
    const started = sup.activate('a.one');
    ready('a.one');
    await started;
    sup.suspend();
    await advance(60 * 60_000);
    sup.resume();
    sup.tick();
    expect(lastHost('a.one').destroyed).toBe(false);
    expect(crashes['a.one']).toBeUndefined();
  });
});

describe('idle shutdown', () => {
  it('asks the extension to deactivate, then stops it after the grace period', async () => {
    const started = sup.activate('a.one');
    ready('a.one');
    await started;
    const host = lastHost('a.one');
    now += DEFAULT_LIMITS.idleShutdownMs + 1;
    host.fromWorker({ v: 1, id: 'hb', method: 'lifecycle.heartbeat', params: {} });
    await vi.advanceTimersByTimeAsync(0);
    sup.tick();
    expect(host.posted).toContainEqual({ v: 1, event: 'deactivate', payload: { reason: 'idle' } });
    expect(host.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(DEFAULT_LIMITS.deactivateGraceMs);
    expect(host.destroyed).toBe(true);
    expect(crashes['a.one']).toBeUndefined();
  });
});

describe('activation claim', () => {
  it('is given once per host, however many callers waited for it', async () => {
    const both = Promise.all([sup.activate('a.one'), sup.activate('a.one')]);
    expect(sup.claimActivation('a.one')).toBe(false);
    ready('a.one');
    await both;
    expect([sup.claimActivation('a.one'), sup.claimActivation('a.one')]).toEqual([true, false]);
  });
});
