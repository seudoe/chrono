/**
 * The extension runtime on the desktop: hidden windows, native dialogs and notifications, the
 * computer's own network and key store, and development mode.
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
import { ok, err, type Capability, type Result } from '@kalends/core';
import {
  ExtensionRuntime as SharedRuntime,
  type Platform,
  type RuntimeDeps as SharedDeps,
} from '@kalends/app/extensions/runtime';
import type { DevPanelDto, DevRequest, PendingInstallDto } from '@kalends/app/ipc/contract';
import { EXT_SCHEME } from '@kalends/host/config';
import { loadMocks, type NetworkMock } from '@kalends/host/mocks';
import { nodeTransport } from '@kalends/host/nodeTransport';
import { buildStamp, triggersReload } from '../main/devHost.js';
import { createHostWindow } from './hostWindow.js';
import { resolveRequest, respond } from './serve.js';
import { DevTools } from './devTools.js';

export interface RuntimeDeps extends Omit<SharedDeps, 'platform' | 'dev'> {
  readonly profileDir: string;
  /** Directory of the bundled main process output (`out/`). */
  readonly outDir: string;
  /** A package named on the command line, offered for installation once. */
  readonly startupPackage?: string | undefined;
  /** Development folders were named, and will be (re)installed after start. */
  readonly developing?: boolean;
  readonly getWindow: () => BrowserWindow | undefined;
}

const MAX_PACKAGE_BYTES = 60 * 1024 * 1024;

function electronPlatform(deps: RuntimeDeps): Platform {
  return {
    appVersion: app.getVersion(),
    root: join(deps.profileDir, 'extensions'),
    createHost: ({ id, main, manager, dev, pingEveryMs }) =>
      createHostWindow({
        id,
        main,
        lookup: manager.resolver,
        hostDir: join(deps.outDir, 'extensions', 'host'),
        preload: join(deps.outDir, 'extensions', 'hostPreload.cjs'),
        devTools: dev,
        pingEveryMs,
      }),
    memoryOf: (pid) => {
      const m = app.getAppMetrics().find((x) => x.pid === pid);
      return m === undefined ? undefined : m.memory.workingSetSize * 1024;
    },
    notify: (title, body, onClick) => {
      const n = new Notification({ title, body });
      if (onClick !== undefined) n.on('click', onClick);
      n.show();
    },
    openExternal: (url) => void shell.openExternal(url),
    resolve: async (host) => (await dnsLookup(host, { all: true })).map((a) => a.address),
    transport: nodeTransport,
    cipher: {
      available: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptStringAsync(s),
      decrypt: async (b) => (await safeStorage.decryptStringAsync(b)).result,
    },
    environment: () => ({
      platform: process.platform,
      locale: app.getLocale(),
      theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
    }),
    online: () => net.isOnline(),
    onAc: () => !powerMonitor.isOnBatteryPower(),
    onSleep: (sleep, wake) => {
      powerMonitor.on('suspend', sleep);
      powerMonitor.on('resume', wake);
    },
    log: (line) => {
      process.stderr.write(`${line}\n`);
    },
  };
}

export class ExtensionRuntime extends SharedRuntime {
  private readonly devTools: DevTools | undefined;
  private readonly devFolders = new Map<string, string>();
  private readonly watchers: FSWatcher[] = [];
  private startupTaken = false;

  constructor(private readonly desktop: RuntimeDeps) {
    const devTools = desktop.developing === true ? new DevTools() : undefined;
    super({ ...desktop, platform: electronPlatform(desktop), dev: devTools });
    this.devTools = devTools;
  }

  protected override reloading(id: string): boolean {
    return this.desktop.developing === true && this.manager.info(id)?.dev === true;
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
    if (this.desktop.safeMode) return;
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
  override async devControl(request: DevRequest): Promise<DevPanelDto | null> {
    const dev = this.devTools;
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
      !this.desktop.safeMode && this.manager.isRunnable(id) ? this.manager.resolver(id) : undefined;
    const r = resolveRequest(url, lookup, join(this.desktop.outDir, 'extensions', 'host'));
    return respond(r, r.kind === 'file' ? new URL(url).hostname : undefined);
  }

  /** Opens the native picker and stages what the user chose. The renderer never names a path. */
  async pickPackage(
    kind: 'zip' | 'folder' | 'startup',
  ): Promise<Result<PendingInstallDto | null, { code: string; message: string }>> {
    if (kind === 'startup') {
      const path = this.startupTaken ? undefined : this.desktop.startupPackage;
      this.startupTaken = true;
      return path === undefined ? ok(null) : this.stageFile(path);
    }
    const opts =
      kind === 'zip'
        ? {
            properties: ['openFile' as const],
            filters: [{ name: 'Kalends extension', extensions: ['chx', 'zip', 'kalendsext'] }],
          }
        : { properties: ['openDirectory' as const] };
    const win = this.desktop.getWindow();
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

  override stop(): void {
    for (const w of this.watchers) w.close();
    super.stop();
  }
}
