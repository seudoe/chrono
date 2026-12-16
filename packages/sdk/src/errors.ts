/** Errors an extension can catch. Codes are stable and never renamed. */
import type { RpcErrorCode } from '@kalends/protocol';

export type KalendsErrorCode = RpcErrorCode;

const RETRYABLE: ReadonlySet<string> = new Set([
  'RATE_LIMITED',
  'NETWORK_FAILED',
  'NETWORK_TIMEOUT',
  'TOO_MANY_REQUESTS_IN_FLIGHT',
  'AI_UNAVAILABLE',
  'REVISION_CONFLICT',
]);

/** Thrown by every `api.*` call that fails. */
export class KalendsError extends Error {
  /** Stable machine-readable code, for example `CAPABILITY_MISSING`. */
  readonly code: KalendsErrorCode;
  /** Extra detail: `capability`, `retryAfterMs`, `currentRevision`, `origin`. */
  readonly data: Readonly<Record<string, unknown>>;
  /** True when trying again later can succeed. */
  readonly retryable: boolean;

  constructor(code: KalendsErrorCode, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'KalendsError';
    this.code = code;
    this.data = data;
    this.retryable = RETRYABLE.has(code);
  }
}

/** Narrows an unknown error, optionally to one code. */
export function isKalendsError(error: unknown, code?: KalendsErrorCode): error is KalendsError {
  // By name as well as by class: the test tools bundle their own copy of this class.
  const ours =
    error instanceof KalendsError ||
    (error instanceof Error && error.name === 'KalendsError' && 'code' in error);
  return ours && (code === undefined || (error as KalendsError).code === code);
}

/**
 * Runs `fn` again after a retryable failure, waiting for `retryAfterMs` when the host says so.
 *
 * @example await withRetry(() => api.items.upsertMany(contests), { retries: 3 });
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { retries?: number; on?: readonly KalendsErrorCode[]; delayMs?: number } = {},
): Promise<T> {
  const { retries = 2, on = ['RATE_LIMITED', 'NETWORK_TIMEOUT'], delayMs = 1000 } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= retries || !isKalendsError(e) || !on.includes(e.code)) throw e;
      const wait = e.data.retryAfterMs;
      await new Promise((r) => setTimeout(r, typeof wait === 'number' ? wait : delayMs));
    }
  }
}
