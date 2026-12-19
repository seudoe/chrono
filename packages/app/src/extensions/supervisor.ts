/**
 * HostSupervisor (prompt 05 §5.6, §8): owns the lifetime of every extension host. Activation with
 * a deadline, heartbeat, idle shutdown, a cap on concurrent hosts with an LRU eviction and a
 * queue, crash accounting with quarantine (3 crashes in 10 minutes), memory polling, and kill
 * switches. The window factory is injected so all of it is tested without Electron.
 */
import { eventMessage } from '@synqroy/protocol';
import { ok } from '@synqroy/core';
import type { ExtensionLimits } from '@synqroy/host/config';
import type { Conn, Handler, RpcRouter } from '@synqroy/host/router';

export interface HostLike {
  pid(): number;
  post(message: unknown): void;
  onMessage(cb: (message: unknown) => void): void;
  onClosed(cb: (reason: 'closed' | 'crashed' | 'unresponsive') => void): void;
  destroy(): void;
}

export type ActivationError =
  'not_installed' | 'not_active' | 'timeout' | 'crashed' | 'queue_timeout';

export interface SupervisorDeps {
  readonly limits: ExtensionLimits;
  readonly clock: () => number;
  readonly createHost: (extensionId: string) => HostLike;
  readonly isRunnable: (extensionId: string) => boolean;
  /** Records a crash and returns the crash times still inside the window. */
  readonly recordCrash: (extensionId: string, at: number) => readonly number[];
  readonly quarantine: (extensionId: string, reason: string) => void;
  readonly memoryOf?: (pid: number) => number | undefined;
  /** True while the user has one of the extension's views open: it must not idle out. */
  readonly holdsOpen?: (id: string) => boolean;
  readonly log: (extensionId: string, level: 'info' | 'warn' | 'error', message: string) => void;
  readonly onState?: (extensionId: string, state: HostState) => void;
}

export type HostState = 'starting' | 'running' | 'stopped' | 'crashed' | 'quarantined';

interface Running {
  readonly host: HostLike;
  readonly conn: Conn;
  readonly ready: Promise<boolean>;
  readyResolve: (ok: boolean) => void;
  lastBeat: number;
  /** The `activate` event has been claimed for this host. */
  claimed?: boolean;
  /** Set while an idle host gets its chance to run `deactivate`. */
  closing?: ReturnType<typeof setTimeout> | undefined;
  lastActivity: number;
  startedAt: number;
  state: HostState;
  /** Why we stopped it ourselves (so a close is not counted as a crash). */
  intentional: boolean;
}

export class HostSupervisor {
  private readonly hosts = new Map<string, Running>();
  private readonly waiting: { id: string; go: () => void }[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private asleep = false;
  private router: RpcRouter | undefined;
  private connSeq = 0;

  constructor(private readonly deps: SupervisorDeps) {}

  attach(router: RpcRouter): void {
    this.router = router;
  }

  /** The lifecycle methods are the supervisor's own; the router dispatches them here. */
  handlers(): Record<string, Handler> {
    return {
      'lifecycle.ready': (_p, ctx) => {
        this.hosts.get(ctx.conn.extensionId)?.readyResolve(true);
        return ok(null);
      },
      'lifecycle.heartbeat': (_p, ctx) => {
        const h = this.hosts.get(ctx.conn.extensionId);
        if (h !== undefined) h.lastBeat = this.deps.clock();
        return ok(null);
      },
    };
  }

  isActive(id: string): boolean {
    return this.hosts.get(id)?.state === 'running';
  }
  /** True exactly once per started host: whoever gets it sends `activate`. */
  claimActivation(id: string): boolean {
    const h = this.hosts.get(id);
    if (h?.state !== 'running' || h.claimed === true) return false;
    h.claimed = true;
    return true;
  }
  activeIds(): string[] {
    return [...this.hosts.keys()];
  }
  stateOf(id: string): HostState | undefined {
    return this.hosts.get(id)?.state;
  }

  /** Starts the host (or waits for a slot) and resolves once the worker said `lifecycle.ready`. */
  async activate(id: string): Promise<{ ok: true } | { ok: false; reason: ActivationError }> {
    // A host that was told to deactivate cannot take new work: start a fresh one.
    if (this.hosts.get(id)?.closing !== undefined) this.stop(id, 'restarting');
    const existing = this.hosts.get(id);
    if (existing !== undefined) {
      return (await existing.ready) ? { ok: true } : { ok: false, reason: 'crashed' };
    }
    if (!this.deps.isRunnable(id)) return { ok: false, reason: 'not_active' };
    if (this.hosts.size >= this.deps.limits.maxActiveHosts && !this.evictIdle()) {
      const got = await new Promise<boolean>((resolve) => {
        const entry = {
          id,
          go: () => {
            resolve(true);
          },
        };
        this.waiting.push(entry);
        setTimeout(() => {
          const i = this.waiting.indexOf(entry);
          if (i >= 0) {
            this.waiting.splice(i, 1);
            resolve(false);
          }
        }, this.deps.limits.activateTimeoutMs);
      });
      if (!got) return { ok: false, reason: 'queue_timeout' };
      return this.activate(id);
    }
    return this.start(id);
  }

  private async start(id: string): Promise<{ ok: true } | { ok: false; reason: ActivationError }> {
    const now = this.deps.clock();
    const host = this.deps.createHost(id);
    let resolveReady: (ok: boolean) => void = () => undefined;
    const ready = new Promise<boolean>((r) => {
      resolveReady = r;
    });
    const run: Running = {
      host,
      conn: { extensionId: id, kind: 'worker', connId: `w${String(++this.connSeq)}` },
      ready,
      readyResolve: resolveReady,
      lastBeat: now,
      lastActivity: now,
      startedAt: now,
      state: 'starting',
      intentional: false,
    };
    this.hosts.set(id, run);
    this.deps.onState?.(id, 'starting');
    host.onMessage((m) => {
      // Notices from our own bootstrap page are not requests. A worker can forge them, so they may
      // only be logged: never counted as activity, never answered.
      const event = (m as { event?: unknown } | null)?.event;
      if (typeof event === 'string' && event.startsWith('host.')) {
        if (event === 'host.workerError' && run.state === 'starting') {
          const p = (m as { payload?: { message?: unknown } }).payload?.message;
          this.deps.log(
            id,
            'error',
            `Worker error: ${typeof p === 'string' ? p.slice(0, 300) : ''}`,
          );
        }
        return;
      }
      // Heartbeats prove liveness, not use: they must not keep an idle host alive.
      if ((m as { method?: unknown } | null)?.method !== 'lifecycle.heartbeat') {
        run.lastActivity = this.deps.clock();
      }
      void this.router?.handle(run.conn, m).then((reply) => {
        if (reply !== undefined && this.hosts.get(id) === run) host.post(reply);
      });
    });
    host.onClosed((reason) => {
      this.onClosed(id, run, reason);
    });
    this.ensureTimer();
    const deadline = setTimeout(() => {
      if (run.state === 'starting') {
        this.deps.log(id, 'error', 'The extension did not start in time.');
        this.crash(id, run, 'timeout');
        run.readyResolve(false);
      }
    }, this.deps.limits.activateTimeoutMs);
    const okReady = await ready;
    clearTimeout(deadline);
    if (okReady && run.state === 'starting') {
      run.state = 'running';
      this.deps.onState?.(id, 'running');
    }
    return okReady
      ? { ok: true }
      : { ok: false, reason: run.state === 'quarantined' ? 'not_active' : 'crashed' };
  }

  /** Posts an event to the worker if it is running. Returns whether it was delivered. */
  send(id: string, event: string, payload: unknown): boolean {
    const h = this.hosts.get(id);
    if (h?.state !== 'running') return false;
    h.host.post(eventMessage(event, payload));
    return true;
  }

  /** Stops a host on purpose (idle, disabled, uninstalled, updated). Not a crash. */
  stop(id: string, why = 'stopped'): void {
    const h = this.hosts.get(id);
    if (h === undefined) return;
    h.intentional = true;
    h.state = 'stopped';
    clearTimeout(h.closing);
    h.readyResolve(false);
    this.hosts.delete(id);
    this.router?.forget(id);
    h.host.destroy();
    this.deps.log(id, 'info', `Stopped: ${why}`);
    this.deps.onState?.(id, 'stopped');
    this.wake();
  }

  /** Kills a misbehaving host and counts it as a crash. */
  kill(id: string, why: string): void {
    const h = this.hosts.get(id);
    if (h === undefined) return;
    this.crash(id, h, why);
  }

  shutdown(): void {
    for (const id of [...this.hosts.keys()]) this.stop(id, 'app quitting');
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  // ---- internals --------------------------------------------------------------------------------

  private onClosed(id: string, run: Running, reason: 'closed' | 'crashed' | 'unresponsive'): void {
    if (this.hosts.get(id) !== run || run.intentional) return;
    if (reason === 'closed') {
      this.hosts.delete(id);
      this.router?.forget(id);
      run.state = 'stopped';
      run.readyResolve(false);
      this.deps.onState?.(id, 'stopped');
      this.wake();
      return;
    }
    this.crash(id, run, reason);
  }

  private crash(id: string, run: Running, why: string): void {
    if (this.hosts.get(id) !== run) return;
    run.intentional = true;
    this.hosts.delete(id);
    this.router?.forget(id);
    run.readyResolve(false);
    run.host.destroy();
    const times = this.deps.recordCrash(id, this.deps.clock());
    this.deps.log(id, 'error', `The extension stopped unexpectedly (${why}).`);
    if (times.length >= this.deps.limits.quarantineCrashes) {
      run.state = 'quarantined';
      this.deps.quarantine(
        id,
        `${String(times.length)} crashes in ${String(Math.round(this.deps.limits.quarantineWindowMs / 60000))} minutes`,
      );
      this.deps.onState?.(id, 'quarantined');
    } else {
      run.state = 'crashed';
      this.deps.onState?.(id, 'crashed');
    }
    this.wake();
  }

  private evictIdle(): boolean {
    let victim: [string, Running] | undefined;
    for (const e of this.hosts) {
      const [id, h] = e;
      if (h.state !== 'running' || (this.router?.inFlightCount(id) ?? 0) > 0) continue;
      if (victim === undefined || h.lastActivity < victim[1].lastActivity) victim = e;
    }
    if (victim === undefined) return false;
    this.stop(victim[0], 'making room for another extension');
    return true;
  }

  private wake(): void {
    const next = this.waiting.shift();
    next?.go();
  }

  private ensureTimer(): void {
    if (this.timer !== undefined) return;
    const every = Math.max(
      250,
      Math.min(this.deps.limits.heartbeatEveryMs, this.deps.limits.memoryPollMs),
    );
    this.timer = setInterval(() => {
      this.tick();
    }, every);
    // Node keeps running for a timer unless told otherwise; a browser has no such thing.
    (this.timer as { unref?: () => void }).unref?.();
  }

  /** Idle shutdown: tell the extension first, then stop it after the grace period. */
  private retire(id: string, h: Running): void {
    if (h.closing !== undefined) return;
    h.host.post({ v: 1, event: 'deactivate', payload: { reason: 'idle' } });
    h.closing = setTimeout(() => {
      if (this.hosts.get(id) === h) this.stop(id, 'idle');
    }, this.deps.limits.deactivateGraceMs);
  }

  /** The computer is going to sleep: silence from a worker is expected until it wakes. */
  suspend(): void {
    this.asleep = true;
  }

  /** Awake again: time spent asleep counts neither as a missed heartbeat nor as idleness. */
  resume(): void {
    this.asleep = false;
    const now = this.deps.clock();
    for (const h of this.hosts.values()) {
      h.lastBeat = now;
      h.lastActivity = now;
    }
  }

  /** Heartbeat, idle and memory checks. Exposed for tests (fake timers). */
  tick(): void {
    if (this.asleep) return;
    const now = this.deps.clock();
    const { limits } = this.deps;
    for (const [id, h] of [...this.hosts]) {
      if (h.state === 'running' && now - h.lastBeat > limits.heartbeatDeadMs) {
        this.crash(id, h, 'no heartbeat');
        continue;
      }
      if (
        h.state === 'running' &&
        now - h.lastActivity > limits.idleShutdownMs &&
        (this.router?.inFlightCount(id) ?? 0) === 0 &&
        this.deps.holdsOpen?.(id) !== true
      ) {
        this.retire(id, h);
        continue;
      }
      const bytes = this.deps.memoryOf?.(h.host.pid());
      if (bytes !== undefined && bytes > limits.memoryKillBytes) {
        this.deps.log(id, 'error', 'The extension used too much memory.');
        this.crash(id, h, 'memory');
      } else if (bytes !== undefined && bytes > limits.memoryWarnBytes) {
        this.deps.log(id, 'warn', 'The extension is using a lot of memory.');
      }
    }
    if (this.hosts.size === 0 && this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
