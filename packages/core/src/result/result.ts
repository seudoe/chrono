/**
 * Result type and domain errors (prompt 01 §5.3, prompt 02 §2).
 *
 * Domain functions return `Result<T, DomainError>` and never throw on user data. They throw
 * only for programmer bugs (invariant violations), via {@link assertNever} or {@link invariant}.
 *
 * Status: scaffold from prompt 01. Prompt 02 completes the error code registry.
 */

/**
 * Stable error codes. They are part of the public SDK contract: `@chrono/protocol` re-exports
 * them and they are never renamed or reused (prompt 01 §5.3). Add new codes; never edit old ones.
 */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'ACL_DENIED',
  'REVISION_CONFLICT',
  'RECURRENCE_INVALID_RULE',
  'ITEM_INVALID_STATUS',
  'ITEM_ZERO_DURATION',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** A failure the caller can handle. `code` is stable; `message` is for humans and may change. */
export interface DomainError<C extends string = ErrorCode> {
  readonly code: C;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}

export interface Err<E> {
  readonly ok: false;
  readonly error: E;
}

/** Either a success value or a {@link DomainError} (or another error type `E`). */
export type Result<T, E = DomainError> = Ok<T> | Err<E>;

/** Wraps a success value. */
export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

/** Wraps a failure. */
export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}

/**
 * Builds a {@link DomainError}.
 *
 * @example domainError('ACL_DENIED', 'You cannot edit this item', { itemId })
 */
export function domainError<C extends string>(
  code: C,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): DomainError<C> {
  return details === undefined ? { code, message } : { code, message, details };
}

/** Returns true when `code` is a registered {@link ErrorCode}. */
export function isErrorCode(code: string): code is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(code);
}

/**
 * Exhaustiveness check for `switch` over a union: put `default: return assertNever(x)` last
 * (prompt 01 §5.6). Throws because reaching it is a programmer bug.
 */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}

/** Throws when `condition` is false. For invariants only, never for user input. */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invariant violated: ${message}`);
}
