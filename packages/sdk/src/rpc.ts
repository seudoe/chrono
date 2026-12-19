/**
 * The request/response half of the protocol, shared by the worker runtime and the view API.
 * It holds no authority: the host decides what every message may do.
 */
import { SynqroyError, type SynqroyErrorCode } from './errors.js';

export const ENVELOPE = 1;
const MAX_IN_FLIGHT = 64;

export interface CallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number | undefined;
}
export type Call = (method: string, params?: object, options?: CallOptions) => Promise<unknown>;

export interface Rpc {
  readonly call: Call;
  /** Feed every message from the host; returns true when it was a response. */
  receive(message: unknown): boolean;
}

const cancelled = (): SynqroyError => new SynqroyError('CANCELLED', 'The call was cancelled.');

/** Calls that wait for a person have no deadline. */
const waitsForUser = (method: string): boolean =>
  method.startsWith('window.show') || method === 'permissions.request' || method === 'auth.connect';

export function createRpc(post: (message: unknown) => void, defaultTimeoutMs = 30_000): Rpc {
  const waiting = new Map<number, (error: SynqroyError | undefined, result?: unknown) => void>();
  const queue: (() => void)[] = [];
  let next = 0;
  let active = 0;

  const send = (method: string, params: object, options: CallOptions): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = ++next;
      const { signal } = options;
      const limit = options.timeoutMs ?? (method === 'network.fetch' ? 35_000 : defaultTimeoutMs);
      const giveUp = (error: SynqroyError): void => {
        post({ v: ENVELOPE, cancel: id });
        waiting.get(id)?.(error);
      };
      const abort = (): void => {
        giveUp(cancelled());
      };
      const timer = waitsForUser(method)
        ? undefined
        : setTimeout(() => {
            giveUp(new SynqroyError('NETWORK_TIMEOUT', `${method} took too long.`));
          }, limit);
      waiting.set(id, (error, result) => {
        waiting.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        active--;
        queue.shift()?.();
        if (error === undefined) resolve(result);
        else reject(error);
      });
      signal?.addEventListener('abort', abort);
      try {
        post({ v: ENVELOPE, id, method, params });
      } catch {
        waiting.get(id)?.(
          new SynqroyError('VALIDATION_FAILED', `${method}: arguments must be plain data.`),
        );
      }
    });

  return {
    async call(method, params = {}, options = {}) {
      if (options.signal?.aborted === true) throw cancelled();
      if (active >= MAX_IN_FLIGHT) await new Promise<void>((r) => queue.push(r));
      active++;
      return send(method, params, options);
    },
    receive(message) {
      const m = message as {
        id?: unknown;
        result?: unknown;
        error?: { code: SynqroyErrorCode; message: string; data?: Record<string, unknown> };
      } | null;
      if (typeof m?.id !== 'number') return false;
      const done = waiting.get(m.id);
      if (m.error === undefined) done?.(undefined, m.result);
      else done?.(new SynqroyError(m.error.code, m.error.message, m.error.data));
      return true;
    },
  };
}
