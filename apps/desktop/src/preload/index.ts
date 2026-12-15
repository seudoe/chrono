/**
 * Sandboxed preload. Exposes `window.kalends`: one function per contract method (generated from
 * the contract, never hand-written channel strings) plus the change-event subscription. No raw
 * `ipcRenderer`, no generic invoke.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { contract, type ChangeBatchDto } from '@kalends/app/ipc/contract';
import { methodsOf } from '@kalends/app/ipc/define';

const CHANGE_CHANNEL = 'kalends:change';
const EVENT_CHANNEL = 'kalends:event';

const api: Record<string, Record<string, (params?: unknown) => Promise<unknown>>> = {};
for (const { domain, name, channel } of methodsOf(contract)) {
  if (domain === 'xhost') continue; // internal: main ↔ data service only
  const d = (api[domain] ??= {});
  d[name] = (params?: unknown) => ipcRenderer.invoke(channel, params ?? {});
}

export interface AppEvent {
  readonly type:
    | 'open-item'
    | 'quick-add'
    | 'new-item'
    | 'navigate'
    | 'fatal'
    | 'notification'
    | 'update-ready'
    | 'assistant'
    | 'account'
    | 'ext-ui';
  readonly payload?: unknown;
}

contextBridge.exposeInMainWorld('kalends', {
  ...api,
  platform: process.platform,
  onChange(cb: (batch: ChangeBatchDto) => void): () => void {
    const listener = (_e: unknown, batch: ChangeBatchDto): void => {
      cb(batch);
    };
    ipcRenderer.on(CHANGE_CHANNEL, listener);
    return () => ipcRenderer.removeListener(CHANGE_CHANNEL, listener);
  },
  onEvent(cb: (e: AppEvent) => void): () => void {
    const listener = (_e: unknown, event: AppEvent): void => {
      cb(event);
    };
    ipcRenderer.on(EVENT_CHANNEL, listener);
    return () => ipcRenderer.removeListener(EVENT_CHANNEL, listener);
  },
});
