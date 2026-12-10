/**
 * The Electron wiring of the extension host (prompt 05). Everything with logic lives in the pure
 * modules next to this file; this only connects them to windows, dialogs, notifications and the
 * data service.
 */
import { existsSync, watch, type FSWatcher } from 'node:fs';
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
  shell,
  BrowserWindow,
} from 'electron';
import type { ApiClient } from '@chrono/api-client';
import { err, ok, type Capability, type Result } from '@chrono/core';
import { API_VERSION, methodDef } from '@chrono/protocol';
import type {
  ChangeBatchDto,
  ExtensionSettingsDto,
  ExtensionUiEvent,
  PendingInstallDto,
  DevPanelDto,
  DevRequest,
} from '../shared/ipc/contract.js';
import type { IpcResult } from '../shared/ipc/define.js';
import { isDataMethod } from '@chrono/host/extData';
import { buildStamp, triggersReload } from '../main/devHost.js';
import { AuthBroker } from '@chrono/host/auth';
import { DEFAULT_LIMITS, EXT_COMPAT_VERSION, EXT_SCHEME } from '@chrono/host/config';
import { ContributionRegistry } from '@chrono/host/contributions';
import { extError } from '@chrono/host/errors';
import { createHostWindow } from './hostWindow.js';
import { AUTH_KEY_PREFIX, mainHandlers } from '@chrono/host/mainHandlers';
import { ExtensionManager, type Admin } from './manager.js';
import { NetworkBroker } from '@chrono/host/network';
import { RpcRouter } from '@chrono/host/router';
import { resolveRequest, respond } from './serve.js';
import {
  ExtScheduler,
  parseDuration,
  type JobSpec,
  type JobState,
  type JobStore,
} from '@chrono/host/scheduler';
import { HostSupervisor } from './supervisor.js';
import { loadMocks, type NetworkMock } from '@chrono/host/mocks';
import { DevTools } from './devTools.js';
import { nodeTransport } from './transport.js';

export interface RuntimeDeps {
  readonly call: (channel: string, params: unknown) => Promise<IpcResult<unknown>>;
  readonly profileDir: string;
  /** Directory of the bundled main process output (`out/`). */
  readonly outDir: string;
  readonly safeMode: boolean;
  /** A package named on the command line, offered for installation once. */
  readonly startupPackage?: string | undefined;
  /** Development folders were named, and will be (re)installed after start. */
  readonly developing?: boolean;
  readonly getWindow: () => BrowserWindow | undefined;
  readonly openItem: (id: string) => void;
  readonly emit: (event: ExtensionUiEvent) => void;
  /** The signed-in server, for AI and for sharing background jobs between devices. */
  readonly server?: () => ApiClient | undefined;
}

const MAX_PACKAGE_BYTES = 60 * 1024 * 1024;
const TICK_MS = 5000;

export class ExtensionRuntime {
  readonly manager: ExtensionManager;
  readonly contributions: ContributionRegistry;
  private ticking = false;
  /** `extensionId/viewId` of every view the renderer has mounted. */
  private readonly openViews = new Set<string>();
  private readonly supervisor: HostSupervisor;
  private readonly router: RpcRouter;
  private readonly scheduler: ExtScheduler;
  private readonly jobs = new Map<string, JobState>();
  private readonly crashes = new Map<string, number[]>();
  private timer: NodeJS.Timeout | undefined;
  private readonly watchers: FSWatcher[] = [];
  private startupTaken = false;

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
    const dev = deps.developing === true ? new DevTools() : undefined;
    this.dev = dev;
    const log = (id: string, level: string, message: string): void => {
      dev?.add({
        kind: 'log',
        extensionId: id,
        method: level,
        outcome: level === 'error' ? 'error' : 'ok',
        detail: message,
      });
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
        if ((this.upgrading.get(id) ?? 0) > at) void this.undoUpdate(id);
        return times;
      },
      quarantine: (id, reason) => {
        log(id, 'error', `Quarantined: ${reason}`);
        this.crashes.delete(id);
        void this.manager.quarantine(id);
        this.notify(
          id,
          this.manager.manifestOf(id)?.displayName ?? id,
          'Turned off after crashing repeatedly. You can turn it on again in Extensions.',
        );
      },
      memoryOf: (pid) => {
        const m = app.getAppMetrics().find((x) => x.pid === pid);
        return m === undefined ? undefined : m.memory.workingSetSize * 1024;
      },
      log,
      holdsOpen: (id) => [...this.openViews].some((k) => k.startsWith(`${id}/`)),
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
      isDev: (id) => this.manager.caller(id)?.dev === true,
      mountOf: (id) => this.manager.mountOf(id),
      toWorker: (id, viewId, message) =>
        this.supervisor.send(id, 'view.message', { viewId, message }),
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

    const resolve = async (host: string): Promise<string[]> =>
      (await dnsLookup(host, { all: true })).map((a) => a.address);
    const network: NetworkBroker = new NetworkBroker({
      resolve: dev === undefined ? resolve : dev.resolver(resolve),
      transport: dev === undefined ? nodeTransport : dev.transport(nodeTransport),
      // Where data goes, per origin (no paths or bodies), for the user to read.
      audit: (e, id) => {
        const outcome = e.outcome === 'failed' ? 'error' : e.outcome;
        record(id, `${e.method} ${e.origin}`, outcome);
        dev?.add({ kind: 'network', extensionId: id, method: `${e.method} ${e.origin}`, outcome });
      },
      appVersion: app.getVersion(),
      timeoutMs: limits.network.timeoutMs,
      maxResponseBytes: limits.network.maxResponseBytes,
      maxRedirects: limits.network.maxRedirects,
      maxConcurrent: limits.network.maxConcurrent,
      tokenFor: (id, connection) => auth.tokenFor(id, connection),
      refresh: (id, connection) => auth.refresh(id, connection),
    });
    const cipher = {
      available: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: (s: string) => safeStorage.encryptStringAsync(s),
      decrypt: async (b: Buffer) => (await safeStorage.decryptStringAsync(b)).result,
    };
    const auth: AuthBroker = new AuthBroker({
      provider: (id, providerId) =>
        this.manager.manifestOf(id)?.contributes.authProviders.find((p) => p.id === providerId),
      providers: (id) => this.manager.manifestOf(id)?.contributes.authProviders ?? [],
      post: async (id, url, form) => {
        const caller = this.manager.caller(id);
        if (caller === undefined) return undefined;
        // The same guard as any request, limited to the endpoint's own origin.
        const r = await network.fetch(
          { extensionId: id, dev: caller.dev, approvedOrigins: [new URL(url).origin] },
          {
            url,
            method: 'POST',
            headers: {
              accept: 'application/json',
              'content-type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams(form).toString(),
          },
        );
        if (!r.ok) return undefined;
        try {
          return JSON.parse(r.value.body) as Record<string, unknown>;
        } catch {
          return undefined;
        }
      },
      openExternal: (url) => void shell.openExternal(url),
      consent: (id, text, signal) => this.contributions.consent(id, text, signal),
      showCode: (id, text, signal) => this.contributions.showCode(id, text, signal),
      load: async (id, providerId) => {
        const r = await admin('secretGet', { id, key: AUTH_KEY_PREFIX + providerId });
        if (!r.ok || typeof r.value !== 'string') return undefined;
        return cipher.decrypt(Buffer.from(r.value, 'base64')).catch(() => undefined);
      },
      save: async (id, providerId, value) => {
        if (!(await cipher.available())) return false;
        const r = await admin('secretPut', {
          id,
          key: AUTH_KEY_PREFIX + providerId,
          blob: (await cipher.encrypt(value)).toString('base64'),
        });
        return r.ok;
      },
      remove: async (id, providerId) => {
        await admin('secretDelete', { id, key: AUTH_KEY_PREFIX + providerId });
      },
      now: () => new Date().toISOString(),
      sleep: (ms, signal) =>
        new Promise((resolve) => {
          const done = (): void => {
            clearTimeout(t);
            signal.removeEventListener('abort', done);
            resolve();
          };
          const t = setTimeout(done, ms);
          signal.addEventListener('abort', done);
        }),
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
          cipher,
          auth,
          ai: async (extensionId, prompt, schema) =>
            deps.server?.()?.aiComplete({
              extensionId,
              prompt,
              ...(schema === undefined ? {} : { schema }),
            }),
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
        'lifecycle.failed': (p, { conn }) => {
          const id = conn.extensionId;
          log(id, 'error', `Failed to start: ${(p as { message: string }).message}`);
          if ((this.upgrading.get(id) ?? 0) > Date.now()) void this.undoUpdate(id);
          return ok(null);
        },
      },
      audit: (e) => {
        record(e.extensionId, e.method, e.outcome, e.code);
      },
      trace: (e) => {
        if (e.method.startsWith('lifecycle.') || e.method.startsWith('log.')) return;
        dev?.add({
          kind: 'call',
          extensionId: e.extensionId,
          method: e.method,
          outcome: e.outcome,
          ...(e.code === undefined ? {} : { code: e.code }),
          // Secrets never reach the log, even in development.
          detail: e.method.startsWith('secrets.') ? '(hidden)' : e.params,
        });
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
  private readonly dev: DevTools | undefined;
  private readonly devFolders = new Map<string, string>();
  private readonly upgrading = new Map<string, number>();
  private readonly notify: (id: string, title: string, body: string) => void;

  async start(): Promise<void> {
    powerMonitor.on('suspend', () => {
      this.broadcast('lifecycle.suspend');
      this.supervisor.suspend();
    });
    powerMonitor.on('resume', () => {
      this.supervisor.resume();
      this.broadcast('lifecycle.resume');
    });
    await this.manager.refresh();
    const saved = await this.admin('jobsList', {});
    if (saved.ok) {
      for (const j of saved.value as ({ id: string; jobId: string } & JobState)[]) {
        this.jobs.set(`${j.id}/${j.jobId}`, j);
      }
    }
    if (this.deps.safeMode) return;
    for (const id of this.manager.ids()) {
      // A development folder is about to be installed again; do not start the old copy first.
      if (this.deps.developing === true && this.manager.info(id)?.dev === true) continue;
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
    const r = await this.supervisor.activate(id);
    if (!r.ok) return false;
    if (this.supervisor.claimActivation(id)) {
      const info = this.manager.info(id);
      const mount = info?.mountDirectoryId ?? null;
      this.supervisor.send(id, 'activate', {
        reason,
        extension: {
          id,
          version: info?.version ?? '0.0.0',
          mode: info?.dev === true ? 'development' : 'production',
          apiVersion: API_VERSION,
        },
        mount: mount === null ? null : { directoryId: mount },
        ...(command === undefined ? {} : { command }),
      });
    }
    return true;
  }

  /** After an install or update, if the extension asked to hear about it. */
  installed(id: string, upgraded: boolean): void {
    const reason = upgraded ? 'onUpgrade' : 'onInstall';
    if (this.manager.manifestOf(id)?.activationEvents.includes(reason) === true) {
      // A crash while the new version migrates its data puts the previous version back.
      if (upgraded) this.upgrading.set(id, Date.now() + 60_000);
      void this.activate(id, reason);
    }
  }

  private async undoUpdate(id: string): Promise<void> {
    this.upgrading.delete(id);
    const name = this.manager.manifestOf(id)?.displayName ?? id;
    const back = await this.manager.rollback(id);
    if (!back.ok) return;
    this.crashes.delete(id);
    this.notify(id, name, `The update failed to start, so version ${back.value.version} is back.`);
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
        for (const d of this.scheduler.due(id, jobs)) void this.runShared(id, d.job);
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

  /** Skips a job another of the user's devices has taken. Offline or signed out, it just runs. */
  private async runShared(id: string, job: JobSpec): Promise<void> {
    const server = this.deps.server?.();
    if (server !== undefined) {
      const seconds = Math.max(1, Math.round((parseDuration(job.every) ?? 0) / 1000));
      const lease = await server.lease(id, job.id, seconds).catch(() => ({ granted: true }));
      if (!lease.granted) return;
    }
    await this.runJob(id, job);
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

  /**
   * Development mode: installs each unpacked folder with the permissions its manifest asks for,
   * and installs it again whenever its files change.
   */
  async loadDevelopment(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      let stamp = buildStamp(path);
      await this.installDevelopment(path);
      let pending: NodeJS.Timeout | undefined;
      try {
        this.watchers.push(
          watch(path, { recursive: true }, (_event, file) => {
            const marker = existsSync(join(path, 'dist', '.build-id'));
            if (file !== null && !triggersReload(file, marker)) return;
            clearTimeout(pending);
            pending = setTimeout(() => {
              const next = buildStamp(path);
              if (next !== undefined && next === stamp) return;
              stamp = next;
              void this.installDevelopment(path);
            }, 500);
          }),
        );
      } catch {
        process.stderr.write(`[ext dev] ${path} cannot be watched\n`);
      }
    }
  }

  private async installDevelopment(path: string): Promise<void> {
    if (this.deps.safeMode) return;
    const staged = await this.manager.stage({ kind: 'folder', path });
    if (!staged.ok) {
      process.stderr.write(`[ext dev] ${path}: ${staged.error.message}\n`);
      return;
    }
    const p = staged.value;
    const installed = await this.manager.install(p.token, {
      capabilities: [...p.required, ...p.optional] as Capability[],
      origins: [...p.origins],
      manageOwnItems: true,
    });
    if (!installed.ok) {
      process.stderr.write(`[ext dev] ${p.id}: ${installed.error.message}\n`);
      return;
    }
    this.devFolders.set(p.id, path);
    const events = this.manager.manifestOf(p.id)?.activationEvents ?? [];
    if (events.includes('onStartupFinished')) void this.activate(p.id, 'onStartupFinished');
    else this.installed(p.id, p.installedVersion !== null);
  }

  /** The Dev panel and the test driver. `null` in a normal window. */
  async devControl(request: DevRequest): Promise<DevPanelDto | null> {
    const dev = this.dev;
    if (dev === undefined) return null;
    if (request.clear === true) dev.clear();
    const mocks =
      request.useMocks === undefined
        ? undefined
        : request.useMocks
          ? [...this.devFolders.values()]
              .map((folder) => join(folder, 'test', 'fixtures', 'network'))
              .filter((folder) => existsSync(folder))
              .flatMap((folder) => loadMocks(folder))
          : null;
    dev.setNetwork({
      offline: request.offline,
      delayMs: request.delayMs,
      mocks: (request.mocks as NetworkMock[] | undefined) ?? mocks,
    });
    if (request.reload !== undefined) {
      const folder = this.devFolders.get(request.reload);
      if (folder !== undefined) await this.installDevelopment(folder);
    }
    if (request.runJob !== undefined) {
      const { id, jobId } = request.runJob;
      const job = this.manager.manifestOf(id)?.contributes.jobs.find((j) => j.id === jobId);
      if (job !== undefined) await this.runJob(id, job);
    }
    if (request.inspect !== undefined) {
      const prefix = `${EXT_SCHEME}://${request.inspect}/`;
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.webContents.getURL().startsWith(prefix))
          w.webContents.openDevTools({ mode: 'detach' });
      }
    }
    return {
      ...dev.state(request.since),
      extensions: [...this.devFolders.keys()].map((id) => ({
        id,
        version: this.manager.info(id)?.version ?? '0.0.0',
        jobs: this.manager.manifestOf(id)?.contributes.jobs.map((j) => j.id) ?? [],
      })),
    };
  }

  /** Serves package files to view iframes in the app's session. */
  serveView(url: string): Promise<Response> {
    const lookup = (id: string) =>
      !this.deps.safeMode && this.manager.isRunnable(id) ? this.manager.resolver(id) : undefined;
    const r = resolveRequest(url, lookup, join(this.deps.outDir, 'extensions', 'host'));
    return respond(r, r.kind === 'file' ? new URL(url).hostname : undefined);
  }

  private hasView(id: string, viewId: string): boolean {
    return (
      !this.deps.safeMode &&
      this.manager.isRunnable(id) &&
      this.manager.manifestOf(id)?.contributes.views.some((v) => v.id === viewId) === true
    );
  }

  openView(id: string, viewId: string): boolean {
    if (!this.hasView(id, viewId)) return false;
    this.openViews.add(`${id}/${viewId}`);
    void this.activate(id, 'onView');
    return true;
  }

  closeView(id: string, viewId: string): void {
    this.openViews.delete(`${id}/${viewId}`);
  }

  /** A request from a view: same checks as the worker's, plus the view-only method subset. */
  async viewRequest(
    id: string,
    viewId: string,
    message: unknown,
  ): Promise<Result<{ reply: unknown }, { code: string; message: string }>> {
    if (!this.openViews.has(`${id}/${viewId}`) || !this.hasView(id, viewId)) {
      return err({ code: 'VALIDATION_FAILED', message: 'That view is not open.' });
    }
    if (JSON.stringify(message ?? null).length > DEFAULT_LIMITS.maxMessageBytes) {
      return err({ code: 'VALIDATION_FAILED', message: 'The message is too large.' });
    }
    const conn = { extensionId: id, kind: 'view' as const, viewId, connId: `v:${viewId}` };
    return ok({ reply: (await this.router.handle(conn, message)) ?? null });
  }

  /** A hint only: the extension reads what it may see through `items.changesSince`. */
  onChange(batch: ChangeBatchDto): void {
    if (batch.entities.some((e) => e.type === 'grant')) this.permissionsChanged(batch.seq);
    if (!batch.entities.some((e) => e.type === 'item')) return;
    for (const id of this.supervisor.activeIds()) {
      const approved = this.manager.state(id)?.approved;
      if (approved === undefined || ![...approved].some((c) => c.startsWith('items.read')))
        continue;
      this.supervisor.send(id, 'items.changed', { cursor: batch.seq, items: [], removed: [] });
    }
  }

  private broadcast(event: 'lifecycle.suspend' | 'lifecycle.resume'): void {
    for (const id of this.supervisor.activeIds()) this.supervisor.send(id, event, {});
  }

  /** Tells running extensions to ask again what they may do. */
  permissionsChanged(aclVersion = 0): void {
    for (const id of this.supervisor.activeIds()) {
      const capabilities = [...(this.manager.state(id)?.approved ?? [])];
      this.supervisor.send(id, 'permissions.changed', { capabilities, aclVersion });
    }
  }

  /** Opens the native picker and stages what the user chose. The renderer never names a path. */
  async pickPackage(
    kind: 'zip' | 'folder' | 'startup',
  ): Promise<Result<PendingInstallDto | null, { code: string; message: string }>> {
    if (kind === 'startup') {
      const path = this.startupTaken ? undefined : this.deps.startupPackage;
      this.startupTaken = true;
      return path === undefined ? ok(null) : this.stageFile(path);
    }
    const opts =
      kind === 'zip'
        ? {
            properties: ['openFile' as const],
            filters: [{ name: 'Chrono extension', extensions: ['chx', 'zip', 'chronoext'] }],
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
    return this.stageFile(path);
  }

  private async stageFile(
    path: string,
  ): Promise<Result<PendingInstallDto, { code: string; message: string }>> {
    const size = await stat(path).then(
      (s) => s.size,
      () => undefined,
    );
    if (size === undefined) {
      return err({ code: 'VALIDATION_FAILED', message: 'That file cannot be read.' });
    }
    if (size > MAX_PACKAGE_BYTES) {
      return err({ code: 'VALIDATION_FAILED', message: 'The package is too large.' });
    }
    return this.manager.stage({ kind: 'zip', data: await readFile(path) });
  }

  stop(): void {
    for (const w of this.watchers) w.close();
    if (this.timer !== undefined) clearInterval(this.timer);
    this.supervisor.shutdown();
  }
}
