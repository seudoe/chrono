/**
 * For the page inside an extension view. It can read; to change data, send your logic worker a
 * message and let it do the writing.
 */
import { emitter, type Disposable } from './emitter.js';
import { KalendsError } from './errors.js';
import { createRpc, ENVELOPE } from './rpc.js';
import type { Instant, ProjectedItem, QueryOptions } from './types.js';

export type { Disposable, ProjectedItem, QueryOptions };
export { KalendsError, isKalendsError } from './errors.js';

/** The transport the app injects before your page runs. */
export interface ViewTransport {
  postMessage(message: unknown): void;
  onMessage(listener: (message: unknown) => void): void;
}

export interface ViewEnvironment {
  locale: string;
  zone: string;
  platform: string;
  reducedMotion: boolean;
}

interface Init {
  viewId: string;
  state: unknown;
  tokens: Record<string, string>;
  environment: ViewEnvironment;
}

const MAX_STATE = 64 * 1024;
let acquired = false;

/** Call once per page. */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- ViewApi is derived from this
export function acquireViewApi(
  transport = (globalThis as unknown as { kalendsView?: ViewTransport }).kalendsView,
) {
  if (acquired) throw new Error('acquireViewApi() may only be called once.');
  if (transport === undefined) throw new Error('This page is not running inside a Kalends view.');
  acquired = true;

  const rpc = createRpc((m) => {
    transport.postMessage(m);
  });
  const report = (e: unknown): void => {
    rpc.call('log.error', { message: String(e).slice(0, 2000) }).catch(() => undefined);
  };
  const messages = emitter<unknown>(report);
  const themes = emitter<Record<string, string>>(report);
  const early: unknown[] = [];
  let listening = false;
  let state: unknown = null;
  let tokens: Record<string, string> = {};
  let environment: ViewEnvironment | undefined;
  let init: (v: Init) => void = () => undefined;
  const ready = new Promise<Init>((r) => {
    init = r;
  });

  transport.onMessage((raw) => {
    if (rpc.receive(raw)) return;
    const m = raw as { v?: unknown; event?: unknown; payload?: unknown } | null;
    if (m?.v !== ENVELOPE) return;
    if (m.event === 'view.init') {
      const p = m.payload as Init;
      ({ state, tokens, environment } = p);
      init(p);
    } else if (m.event === 'theme.changed') {
      tokens = (m.payload as { tokens: Record<string, string> }).tokens;
      void themes.fire(tokens);
    } else if (m.event === 'view.message') {
      const { message } = m.payload as { message: unknown };
      if (listening) void messages.fire(message);
      else if (early.length < 100) early.push(message);
    }
  });

  const run = async <R>(method: string, params?: object): Promise<R> =>
    (await rpc.call(method, params)) as R;

  return {
    /** Resolves when the app has sent the saved state, theme and environment. */
    ready: ready.then(() => undefined),
    /** Sends to your logic worker. */
    postMessage: async (message: unknown): Promise<void> => {
      const { viewId } = await ready;
      await rpc.call('views.postMessage', { viewId, message });
    },
    /** Messages from your logic worker; ones that came early go to the first listener. */
    onMessage(handler: (message: unknown) => unknown): Disposable {
      const subscription = messages.event(handler);
      if (!listening) {
        listening = true;
        for (const m of early.splice(0)) void messages.fire(m);
      }
      return subscription;
    },
    /** A read-mostly subset of the extension API. */
    api: {
      items: {
        get: (id: string) => run<ProjectedItem>('items.get', { id }),
        query: (options: QueryOptions = {}) =>
          run<{ items: ProjectedItem[]; nextCursor: string | null }>('items.query', options),
      },
      occurrences: {
        query: (options: { start: Instant; end: Instant; limit?: number }) =>
          run<{ occurrences: { item: ProjectedItem }[]; truncated: boolean }>(
            'occurrences.query',
            options,
          ),
      },
      settings: {
        get: <V = unknown>(key: string) => run<V>('settings.get', { key }),
        getAll: () => run<Record<string, unknown>>('settings.getAll'),
      },
      commands: {
        execute: async (id: string, ...args: unknown[]): Promise<void> => {
          await rpc.call('commands.execute', { id, args });
        },
      },
      window: {
        showMessage: async (
          message: string,
          level: 'info' | 'warning' | 'error' = 'info',
        ): Promise<void> => {
          await rpc.call('window.showMessage', { level, message });
        },
      },
    },
    /** State that survives the view being unloaded while hidden (not an app restart). */
    getState: (): unknown => state,
    /** Up to 64 KB of JSON. */
    setState(value: unknown): void {
      if (JSON.stringify([value]).length > MAX_STATE) {
        throw new KalendsError('PAYLOAD_TOO_LARGE', 'View state is limited to 64 KB.');
      }
      state = value;
      transport.postMessage({ type: 'kalends-view-state', state: value });
    },
    theme: {
      /** The public `--kalends-*` values, already applied to your page as CSS variables. */
      get tokens(): Record<string, string> {
        return tokens;
      },
      onDidChange: themes.event,
    },
    get environment(): ViewEnvironment | undefined {
      return environment;
    },
  };
}

export type ViewApi = ReturnType<typeof acquireViewApi>;
