/**
 * Result type and domain errors (prompt 01 §5.3, prompt 02 §2).
 *
 * Domain functions return `Result<T, DomainError>` and never throw on user data. They throw
 * only for programmer bugs (invariant violations), via {@link assertNever} or {@link invariant}.
 *
 * Status: scaffold from prompt 01. Prompt 02 completes the error code registry.
 */

/**
 * Stable error codes. They are part of the public SDK contract: `@kalends/protocol` re-exports
 * them and they are never renamed or reused (prompt 01 §5.3). Add new codes; never edit old ones.
 */
export const ERROR_CODES = [
  // generic
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'ACL_DENIED',
  'REVISION_CONFLICT',
  // time
  'TIME_INVALID_INSTANT',
  'TIME_INVALID_DATE',
  'TIME_INVALID_ZONE',
  'TIME_OFFSET_NOT_REPRESENTABLE',
  'TIME_INVALID_DURATION',
  'TIME_DURATION_NOT_EXACT',
  'TIME_INVALID_WINDOW',
  // items
  'ITEM_INVALID_STATUS',
  'ITEM_ZERO_DURATION',
  'ITEM_INVALID_SHAPE',
  'ITEM_LOCKED',
  // recurrence
  'RECURRENCE_INVALID_RULE',
  // tree
  'TREE_NAME_INVALID',
  'TREE_NAME_TAKEN',
  'TREE_CYCLE',
  'TREE_TOO_DEEP',
  // query
  'QUERY_INVALID',
  // operations
  'OP_INVALID',
  'UNDO_CONFLICT',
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
