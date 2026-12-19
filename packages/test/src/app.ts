/**
 * Drives the real app, for tests that the mock cannot answer for. The app is started on your
 * folder with an empty profile in a temporary directory, which is deleted afterwards.
 *
 * ```js
 * import { launchApp } from '@synqroy/test/app';
 * const app = await launchApp();              // paths come from `synqroy test --driver`
 * await app.executeCommand('me.thing.sync');
 * await app.waitForIdle();
 * expect(await app.items.list()).toHaveLength(2);
 * await app.close();
 * ```
 *
 * It needs Playwright (`npm install -D playwright`) and uses Playwright's own connection to the
 * app, so the app has no test server in it.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ElectronApplication, Frame, Page } from 'playwright';

export interface LaunchOptions {
  /** The app: its executable, or `apps/desktop` in a checkout. Default: `SYNQROY_APP_PATH`. */
  readonly appPath?: string;
  /** Your extension's folder, already built. Default: `SYNQROY_EXTENSION_PATH`, then `.`. */
  readonly extensionPath?: string;
  /** Folders and items to start with. */
  readonly fixture?: string;
  readonly timeoutMs?: number;
}

export interface AppEntry {
  readonly kind: 'call' | 'log' | 'network';
  readonly method: string;
  readonly outcome: 'ok' | 'denied' | 'error';
  readonly code?: string;
  readonly detail: string;
}

export interface TestApp {
  /** The app's main window, for anything the helpers do not cover. */
  readonly window: Page;
  executeCommand(command: string, ...args: unknown[]): Promise<void>;
  readonly items: {
    /** The owner's view of every item. */
    list(): Promise<{ id: string; title: string }[]>;
  };
  /** Replaces what the person approved. */
  setCapabilities(capabilities: readonly string[]): Promise<void>;
  readonly network: {
    mock(mocks: readonly object[]): Promise<void>;
    offline(offline: boolean): Promise<void>;
  };
  runJob(jobId: string): Promise<void>;
  reload(): Promise<void>;
  /** Calls, log lines and requests so far. */
  entries(): Promise<readonly AppEntry[]>;
  /** Waits until the extension has done nothing for half a second. */
  waitForIdle(timeoutMs?: number): Promise<void>;
  /** Opens one of your views and returns its frame. */
  getViewFrame(viewId: string): Promise<Frame>;
  close(): Promise<void>;
}

interface Reply {
  readonly ok: boolean;
  readonly value: unknown;
  readonly error: { code: string; message: string };
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, timeoutMs: number, probe: () => Promise<T>): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}.`);
    await wait(100);
  }
}

/** How to start the app: a checkout runs through its own Electron. */
export function appCommand(appPath: string): { executablePath: string; args: string[] } {
  const path = resolve(appPath);
  if (!existsSync(path)) throw new Error(`There is no app at ${path}.`);
  if (!statSync(path).isDirectory()) return { executablePath: path, args: [] };
  const require = createRequire(join(path, 'package.json'));
  return { executablePath: require('electron') as string, args: [path] };
}

export async function launchApp(options: LaunchOptions = {}): Promise<TestApp> {
  const appPath = options.appPath ?? process.env.SYNQROY_APP_PATH;
  if (appPath === undefined || appPath === '') {
    throw new Error('Set appPath, or run the tests with `synqroy test --driver`.');
  }
  const extension = resolve(options.extensionPath ?? process.env.SYNQROY_EXTENSION_PATH ?? '.');
  const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8')) as {
    id: string;
    contributes?: { views?: { id: string; title: string; entry: string }[] };
  };
  const timeout = options.timeoutMs ?? 30_000;
  const { _electron } = await import('playwright');
  const data = mkdtempSync(join(tmpdir(), 'synqroy-test-'));
  const command = appCommand(appPath);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (e): e is [string, string] => e[0] !== 'ELECTRON_RUN_AS_NODE' && e[1] !== undefined,
    ),
  );
  const electron: ElectronApplication = await _electron.launch({
    executablePath: command.executablePath,
    args: [
      ...command.args,
      `--user-data-dir=${data}`,
      // A covered window stops drawing frames, and Playwright then waits forever to click.
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-features=CalculateNativeWinOcclusion',
      `--extensionDevelopmentPath=${extension}`,
      '--profile=test',
      ...(process.env.SYNQROY_HEADLESS === '1' ? ['--hidden-window'] : []),
      ...(options.fixture === undefined ? [] : [`--seed=${resolve(options.fixture)}`]),
    ],
    env,
    timeout,
  });
  const output: string[] = [];
  electron.process().stderr?.on('data', (d: Buffer) => output.push(d.toString()));
  const close = async (): Promise<void> => {
    await electron.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };

  const entries: AppEntry[] = [];
  let since = 0;
  try {
    const window = await electron.firstWindow({ timeout });

    const call = async (group: string, name: string, params: object): Promise<unknown> => {
      // Runs in the page, where `synqroy` is the app's own bridge.
      const reply = await window.evaluate(
        ([g, n, p]) =>
          (
            globalThis as unknown as {
              synqroy: Record<string, Record<string, (params: object) => Promise<Reply>>>;
            }
          ).synqroy[g]?.[n]?.(p),
        [group, name, params] as const,
      );
      if (reply === undefined) throw new Error(`The app has no ${group}.${name}.`);
      if (!reply.ok) throw new Error(`${group}.${name}: ${reply.error.message}`);
      return reply.value;
    };

    const dev = async (change: object = {}): Promise<number> => {
      const { panel } = (await call('extensions', 'dev', { since, ...change })) as {
        panel: {
          entries: (AppEntry & { seq: number })[];
          extensions: { id: string }[];
        } | null;
      };
      if (panel === null) throw new Error('The app did not start in development mode.');
      for (const e of panel.entries) {
        entries.push(e);
        since = e.seq;
      }
      return panel.extensions.length;
    };

    await until('the extension to load', timeout, () => dev().then((n) => n > 0));

    const info = async (): Promise<{ origins: string[]; manageOwnItems: boolean }> => {
      const all = (await call('extensions', 'list', {})) as {
        id: string;
        approvedOrigins?: string[];
        manageOwnItems?: boolean;
      }[];
      const own = all.find((x) => x.id === manifest.id);
      return { origins: own?.approvedOrigins ?? [], manageOwnItems: own?.manageOwnItems ?? true };
    };

    return {
      window,
      executeCommand: async (id, ...args) => {
        await call('extensions', 'runCommand', { id: manifest.id, command: id, args });
      },
      items: {
        list: async () => (await call('items', 'rows', {})) as { id: string; title: string }[],
      },
      setCapabilities: async (capabilities) => {
        await call('extensions', 'setApproval', {
          id: manifest.id,
          capabilities,
          ...(await info()),
        });
      },
      network: {
        mock: async (mocks) => {
          await dev({ mocks });
        },
        offline: async (offline) => {
          await dev({ offline });
        },
      },
      runJob: async (jobId) => {
        await dev({ runJob: { id: manifest.id, jobId } });
      },
      reload: async () => {
        await dev({ reload: manifest.id });
      },
      entries: async () => {
        await dev();
        return entries;
      },
      waitForIdle: async (ms = timeout) => {
        let seen = -1;
        let quietSince = Date.now();
        await until('the extension to be idle', ms, async () => {
          await dev();
          if (since !== seen) {
            seen = since;
            quietSince = Date.now();
          }
          return Date.now() - quietSince >= 500;
        });
      },
      getViewFrame: async (viewId) => {
        const view = manifest.contributes?.views?.find((v) => v.id === viewId);
        if (view === undefined) throw new Error(`The manifest has no view "${viewId}".`);
        const url = `synqroy-ext://${manifest.id}/${view.entry}`;
        const find = (): Frame | undefined => window.frames().find((f) => f.url().startsWith(url));
        if (find() === undefined) {
          // A dispatched click: the activity bar may keep an entry out of sight in a small window.
          const entry = window.locator(`[id="activity-view:${manifest.id}:${viewId}"]`);
          await entry.waitFor({ state: 'attached', timeout });
          await entry.evaluate((e) => {
            (e as unknown as { click(): void }).click();
          });
        }
        const frame = await until(`the view ${viewId}`, timeout, () => Promise.resolve(find()));
        if (frame === undefined) throw new Error(`The view ${viewId} did not open.`);
        await frame.waitForLoadState();
        return frame;
      },
      close,
    };
  } catch (error) {
    await close();
    throw new Error(`${String(error)}\nApp output:\n${output.join('').slice(-4000)}`, {
      cause: error,
    });
  }
}
