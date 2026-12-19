/**
 * `window.synqroy` for the browser: what the desktop's preload and main process give the screens.
 * Calendar requests go to the data worker; the rest is answered here.
 */
import { INTERNAL_DOMAINS, MAIN_DOMAINS } from '@synqroy/app/data/handlers';
import { contract, type ChangeBatchDto } from '@synqroy/app/ipc/contract';
import { findMethod, methodsOf, type IpcResult } from '@synqroy/app/ipc/define';
import type { AppEvent, Bridge } from '@synqroy/app/ui/api';

export type Handle = (channel: string, params: unknown) => Promise<IpcResult<unknown>>;

export interface BridgeDeps {
  readonly data: Handle;
  /** One handler per desktop "main process" domain. */
  readonly domains: Readonly<Record<string, Handle>>;
  readonly viewDocument: NonNullable<Bridge['viewDocument']>;
}

export interface WebBridge {
  readonly bridge: Bridge;
  readonly changed: (batch: ChangeBatchDto) => void;
  readonly emit: (event: AppEvent) => void;
}

const refuse = (code: 'IPC_FORBIDDEN' | 'IPC_INVALID_PARAMS', message: string) =>
  ({ ok: false, error: { code, message } }) as const;

export function createBridge(deps: BridgeDeps): WebBridge {
  const changes = new Set<(batch: ChangeBatchDto) => void>();
  const events = new Set<(event: AppEvent) => void>();
  const listen = <T>(set: Set<T>, listener: T): (() => void) => {
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  };

  const call = async (channel: string, domain: string, raw: unknown) => {
    const parsed = findMethod(contract, channel)?.params.safeParse(raw ?? {});
    if (parsed === undefined) return refuse('IPC_FORBIDDEN', 'Unknown method.');
    if (!parsed.success) {
      return refuse('IPC_INVALID_PARAMS', parsed.error.issues[0]?.message ?? 'Invalid parameters.');
    }
    if (!MAIN_DOMAINS.has(domain)) return deps.data(channel, parsed.data);
    const handle = deps.domains[domain];
    return handle === undefined
      ? refuse('IPC_FORBIDDEN', 'This is only available in the desktop app.')
      : handle(channel, parsed.data);
  };

  const api: Record<string, Record<string, (params?: unknown) => Promise<unknown>>> = {};
  for (const { domain, name, channel } of methodsOf(contract)) {
    if (INTERNAL_DOMAINS.has(domain)) continue;
    (api[domain] ??= {})[name] = (params) => call(channel, domain, params);
  }

  return {
    bridge: Object.assign(api, {
      platform: 'web',
      viewDocument: deps.viewDocument,
      onChange: (cb: (batch: ChangeBatchDto) => void) => listen(changes, cb),
      onEvent: (cb: (event: AppEvent) => void) => listen(events, cb),
    }) as unknown as Bridge,
    changed: (batch) => {
      for (const cb of changes) cb(batch);
    },
    emit: (event) => {
      for (const cb of events) cb(event);
    },
  };
}
