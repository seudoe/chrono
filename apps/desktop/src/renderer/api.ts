import type { ChangeBatchDto, ChronoApi, IpcError, IpcResult } from '../shared/ipc/index.js';

export interface AppEvent {
  readonly type:
    | 'open-item'
    | 'quick-add'
    | 'new-item'
    | 'navigate'
    | 'fatal'
    | 'notification'
    | 'update-ready'
    | 'account'
    | 'assistant'
    | 'ext-ui';
  readonly payload?: unknown;
}

/** `window.chrono` as the preload defines it: the generated API plus subscriptions. */
export type Bridge = ChronoApi & {
  readonly platform: string;
  onChange(cb: (batch: ChangeBatchDto) => void): () => void;
  onEvent(cb: (e: AppEvent) => void): () => void;
};

declare global {
  interface Window {
    readonly chrono: Bridge;
  }
}

export class ApiError extends Error {
  constructor(readonly error: IpcError) {
    super(error.message);
    this.name = 'ApiError';
  }
  get code(): IpcError['code'] {
    return this.error.code;
  }
}

/** Unwraps a Result into a value, or throws an `ApiError` TanStack Query can surface. */
export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const r = await promise;
  if (!r.ok) throw new ApiError(r.error);
  return r.value;
}

export const api: Bridge = window.chrono;
