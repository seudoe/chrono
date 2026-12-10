/**
 * The Electron wiring of the extension host (prompt 05). Everything with logic lives in the pure
 * modules next to this file; this only connects them to windows, dialogs, notifications and the
 * data service.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  app,
  dialog,
  nativeTheme,
  net,
  Notification,
  powerMonitor,
  safeStorage,
  type BrowserWindow,
} from 'electron';
import { err, ok, type Result } from '@chrono/core';
import { methodDef } from '@chrono/protocol';
import type {
  ChangeBatchDto,
  ExtensionSettingsDto,
  ExtensionUiEvent,
  PendingInstallDto,
} from '../shared/ipc/contract.js';
import type { IpcResult } from '../shared/ipc/define.js';
import { isDataMethod } from '../data/extData.js';
import { DEFAULT_LIMITS, EXT_COMPAT_VERSION } from './config.js';
import { ContributionRegistry } from './contributions.js';
import { extError } from './errors.js';
import { createHostWindow } from './hostWindow.js';
import { mainHandlers } from './mainHandlers.js';
import { ExtensionManager, type Admin } from './manager.js';
import { NetworkBroker } from './network.js';
import { RpcRouter } from './router.js';
import { ExtScheduler, type JobSpec, type JobState, type JobStore } from './scheduler.js';
import { HostSupervisor } from './supervisor.js';
import { nodeTransport } from './transport.js';

export interface RuntimeDeps {
  readonly call: (channel: string, params: unknown) => Promise<IpcResult<unknown>>;
  readonly profileDir: string;
  /** Directory of the bundled main process output (`out/`). */
  readonly outDir: string;
  readonly safeMode: boolean;
  readonly getWindow: () => BrowserWindow | undefined;
  readonly openItem: (id: string) => void;
  readonly emit: (event: ExtensionUiEvent) => void;
}

const MAX_PACKAGE_BYTES = 60 * 1024 * 1024;
const TICK_MS = 5000;

export class ExtensionRuntime {
  readonly manager: ExtensionManager;
  readonly contributions: ContributionRegistry;
  private ticking = false;
  private readonly supervisor: HostSupervisor;
  private readonly router: RpcRouter;
  private readonly scheduler: ExtScheduler;
  private readonly jobs = new Map<string, JobState>();
  private readonly crashes = new Map<string, number[]>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: RuntimeDeps) {
    const limits = DEFAULT_LIMITS;
    const clock = (): number => Date.now();
    const admin: Admin = async (op, args) => {
      const r = await deps.call('xhost.admin', { op, args });
      return r.ok ? ok(r.value) : err({ message: r.error.message, code: r.error.code });
    };
    // Successful reads, heartbeats and log lines are not recorded: they would bury what matters and
    // double the traffic to the data service.
    const record = (
      id: string,
      method: string,
      outcome: 'ok' | 'denied' | 'error',
      code?: string,
    ) => {
      const quiet = method.startsWith('lifecycle.') || method.startsWith('log.');
      if (outcome === 'ok' && (quiet || methodDef(method)?.rate === 'read')) return;
      void admin('auditAdd', { id, method, outcome, ...(code === undefined ? {} : { code }) });
    };
    const log = (id: string, level: string, message: string): void => {
      process.stderr.write(`[ext ${id}] ${level}: ${message.slice(0, 500)}\n`);
    };

    this.supervisor = new HostSupervisor({
      limits,
      clock,
      createHost: (id) => {
        const manifest = this.manager.manifestOf(id);
        const host = createHostWindow({
          id,
          main: manifest?.main ?? '',
          lookup: this.manager.resolver,
          hostDir: join(deps.outDir, 'extensions', 'host'),
          preload: join(deps.outDir, 'extensions', 'hostPreload.cjs'),
          devTools: this.manager.caller(id)?.dev === true,
          pingEveryMs: limits.heartbeatEveryMs,
        });
        return host;
      },
      isRunnable: (id) => !deps.safeMode && this.manager.isRunnable(id),
      recordCrash: (id, at) => {
        const times = [...(this.crashes.get(id) ?? []), at].filter(
          (t) => at - t < limits.quarantineWindowMs,
        );
        this.crashes.set(id, times);
        void admin('recordCrash', { id, at, windowMs: limits.quarantineWindowMs });
        return times;
      },
      quarantine: (id, reason) => {
        log(id, 'error', `Quarantined: ${reason}`);
        this.crashes.delete(id);
        void this.manager.quarantine(id);
      },
      memoryOf: (pid) => {
        const m = app.getAppMetrics().find((x) => x.pid === pid);
        return m === undefined ? undefined : m.memory.workingSetSize * 1024;
      },
      log,
    });

    this.manager = new ExtensionManager({
      root: join(deps.profileDir, 'extensions'),
      appVersion: EXT_COMPAT_VERSION,
      admin,
      supervisor: this.supervisor,
      forgetRouter: (id) => {
        this.router.forget(id);
        this.contributions.forget(id);
      },
      clock,
      onChanged: () => {
        deps.emit({ type: 'changed' });
      },
      inFlight: (id) => this.router.inFlightCount(id),
    });

    this.contributions = new ContributionRegistry({
      ids: () => this.manager.ids(),
      manifestOf: (id) => this.manager.manifestOf(id),
      isRunnable: (id) => !deps.safeMode && this.manager.isRunnable(id),
      emit: deps.emit,
      mountOf: (id) => this.manager.mountOf(id),
      runCommand: (id, command, args) => this.runCommand(id, command, args),
      grant: (id, capability) => this.manager.grantOptional(id, capability),
    });
    const notify = (id: string, title: string, body: string, itemId?: string): void => {
      const name = this.manager.manifestOf(id)?.displayName ?? id;
      // The extension's name is always shown: it cannot pose as Chrono or another app.
      const n = new Notification({ title: `${name}: ${title}`, body });
      if (itemId !== undefined)
        n.on('click', () => {
          deps.openItem(itemId);
        });
      n.show();
    };
    this.notify = notify;

    const network = new NetworkBroker({
      resolve: async (host) => (await dnsLookup(host, { all: true })).map((a) => a.address),
      transport: nodeTransport,
      audit: () => undefined, // the router already audits each `network.fetch`
      appVersion: app.getVersion(),
      timeoutMs: limits.network.timeoutMs,
      maxResponseBytes: limits.network.maxResponseBytes,
      maxRedirects: limits.network.maxRedirects,
      maxConcurrent: limits.network.maxConcurrent,
    });

    const violations = new Map<string, number>();
    this.router = new RpcRouter({
      limits,
      clock,
      state: (id) => this.manager.state(id),
      isData: isDataMethod,
      data: async (extensionId, method, params) => {
        const r = await deps.call('xhost.call', { extensionId, method, params });
        if (r.ok) return ok(r.value);
        return err(extError(r.error.code as never, r.error.message));
      },
      handlers: {
        ...mainHandlers({
          network,
          caller: (id) => this.manager.caller(id),
          admin,
          cipher: {
            available: () => safeStorage.isAsyncEncryptionAvailable(),
            encrypt: (s) => safeStorage.encryptStringAsync(s),
            decrypt: async (b) => (await safeStorage.decryptStringAsync(b)).result,
          },
          notify,
          log,
          environment: () => ({
            appVersion: app.getVersion(),
            platform: process.platform,
            locale: app.getLocale(),
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
          }),
        }),
        ...this.contributions.handlers(),
        ...this.supervisor.handlers(),
      },
      audit: (e) => {
        record(e.extensionId, e.method, e.outcome, e.code);
      },
      onViolation: (conn, what) => {
        const n = (violations.get(conn.extensionId) ?? 0) + 1;
        violations.set(conn.extensionId, n);
        log(conn.extensionId, 'warn', `Protocol violation: ${what}`);
        if (n >= limits.violationsToQuarantine) {
          violations.delete(conn.extensionId);
          void this.manager.quarantine(conn.extensionId);
        }
      },
    });
    this.supervisor.attach(this.router);

    const key = (e: string, j: string): string => `${e}/${j}`;
    const store: JobStore = {
      get: (e, j) => this.jobs.get(key(e, j)),
      put: (e, j, s) => {
        this.jobs.set(key(e, j), s);
        void admin('jobPut', { id: e, jobId: j, ...s });
      },
      remove: (e, j) => {
        this.jobs.delete(key(e, j));
        void admin('jobRemove', { id: e, jobId: j });
      },
    };
    this.scheduler = new ExtScheduler(store, {
      clock,
      online: () => net.isOnline(),
      onAc: () => !powerMonitor.isOnBatteryPower(),
      random: () => Math.random(),
    });
    this.admin = admin;
  }

  private readonly admin: Admin;
  private readonly notify: (id: string, title: string, body: string) => void;

  async start(): Promise<void> {
    await this.manager.refresh();
    const saved = await this.admin('jobsList', {});
    if (saved.ok) {
      for (const j of saved.value as ({ id: string; jobId: string } & JobState)[]) {
        this.jobs.set(`${j.id}/${j.jobId}`, j);
      }
    }
    if (this.deps.safeMode) return;
    for (const id of this.manager.ids()) {
      if (this.manager.manifestOf(id)?.activationEvents.includes('onStartupFinished') === true) {
        void this.activate(id, 'onStartupFinished');
      }
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, TICK_MS);
  }

  /** Starts the host if needed and tells a freshly started worker why. */
  private async activate(id: string, reason: string, command?: string): Promise<boolean> {
    const fresh = !this.supervisor.isActive(id);
    const r = await this.supervisor.activate(id);
    if (!r.ok) return false;
    if (fresh) {
      this.supervisor.send(id, 'activate', {
        reason,
        ...(command === undefined ? {} : { command }),
      });
    }
    return true;
  }

  /** After an install or update, if the extension asked to hear about it. */
  installed(id: string, upgraded: boolean): void {
    const reason = upgraded ? 'onUpgrade' : 'onInstall';
    if (this.manager.manifestOf(id)?.activationEvents.includes(reason) === true) {
      void this.activate(id, reason);
    }
  }

  private async tick(): Promise<void> {
    this.supervisor.tick();
    if (this.ticking) return;
    this.ticking = true;
    try {
      const due = await this.admin('notificationsTake', { now: Date.now() });
      if (due.ok) {
        for (const n of due.value as { id: string; title: string; body: string }[]) {
          this.notify(n.id, n.title, n.body);
        }
      }
      for (const id of this.manager.ids()) {
        if (!this.manager.isRunnable(id)) continue;
        if (this.manager.state(id)?.approved.has('scheduler.background') !== true) continue;
        const jobs = await this.jobsOf(id);
        this.scheduler.sync(id, jobs);
        for (const d of this.scheduler.due(id, jobs)) void this.runJob(id, d.job);
      }
    } finally {
      this.ticking = false;
    }
  }

  /** Jobs from the manifest plus those the extension registered at run time. */
  private async jobsOf(id: string): Promise<JobSpec[]> {
    const declared: JobSpec[] = [...(this.manager.manifestOf(id)?.contributes.jobs ?? [])];
    const dynamic = await this.admin('dynamicJobs', { id });
    if (dynamic.ok) {
      for (const j of dynamic.value as JobSpec[]) {
        if (!declared.some((d) => d.id === j.id)) declared.push(j);
      }
    }
    return declared;
  }

  private async runJob(id: string, job: JobSpec): Promise<void> {
    if ((await this.activate(id, 'onJob')) && this.supervisor.send(id, 'job.run', { id: job.id })) {
      this.scheduler.succeeded(id, job);
    } else this.scheduler.failed(id, job);
  }

  async settings(
    id: string,
  ): Promise<Result<ExtensionSettingsDto, { code: string; message: string }>> {
    const manifest = this.manager.manifestOf(id);
    if (manifest === undefined) {
      return err({ code: 'NOT_FOUND', message: 'That extension is not installed.' });
    }
    const values = await this.admin('settings', { id });
    if (!values.ok) return err({ code: 'NOT_FOUND', message: values.error.message });
    return ok({
      properties: manifest.contributes.settings?.properties ?? {},
      values: values.value as Record<string, unknown>,
    });
  }

  /** A value the user chose; the data service validates it against the manifest. */
  async setSetting(
    id: string,
    key: string,
    value: unknown,
  ): Promise<Result<null, { code: string; message: string }>> {
    const r = await this.admin('settingUpdate', { id, key, value });
    if (!r.ok) return err({ code: 'VALIDATION_FAILED', message: r.error.message });
    const wakes = this.manager.manifestOf(id)?.activationEvents.includes('onSettingChanged');
    if (this.supervisor.isActive(id) || wakes === true) {
      if (await this.activate(id, 'onSettingChanged')) {
        this.supervisor.send(id, 'settings.changed', { key, value });
      }
    }
    return ok(null);
  }

  async runCommand(id: string, command: string, args: unknown[] = []): Promise<boolean> {
    const known = this.manager.manifestOf(id)?.contributes.commands.some((c) => c.id === command);
    if (known !== true) return false;
    const up = await this.activate(id, 'onCommand', command);
    return up && this.supervisor.send(id, 'command.run', { id: command, args });
  }

  /** A hint only: the extension reads what it may see through `items.changesSince`. */
  onChange(batch: ChangeBatchDto): void {
    if (!batch.entities.some((e) => e.type === 'item')) return;
    for (const id of this.supervisor.activeIds()) {
      const approved = this.manager.state(id)?.approved;
      if (approved === undefined || ![...approved].some((c) => c.startsWith('items.read')))
        continue;
      this.supervisor.send(id, 'items.changed', { cursor: batch.seq, items: [], removed: [] });
    }
  }

  /** Opens the native picker and stages what the user chose. The renderer never names a path. */
  async pickPackage(
    kind: 'zip' | 'folder',
  ): Promise<Result<PendingInstallDto | null, { code: string; message: string }>> {
    const opts =
      kind === 'zip'
        ? {
            properties: ['openFile' as const],
            filters: [{ name: 'Chrono extension', extensions: ['zip', 'chronoext'] }],
          }
        : { properties: ['openDirectory' as const] };
    const win = this.deps.getWindow();
    const res =
      win === undefined
        ? await dialog.showOpenDialog(opts)
        : await dialog.showOpenDialog(win, opts);
    const path = res.filePaths[0];
    if (res.canceled || path === undefined) return ok(null);
    if (kind === 'folder') return this.manager.stage({ kind, path });
    if ((await stat(path)).size > MAX_PACKAGE_BYTES) {
      return err({ code: 'VALIDATION_FAILED', message: 'The package is too large.' });
    }
    return this.manager.stage({ kind, data: await readFile(path) });
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.supervisor.shutdown();
  }
}
