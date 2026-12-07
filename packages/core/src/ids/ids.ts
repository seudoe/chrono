/**
 * Identifiers (prompt 01 §4, prompt 02 §2). Every synced row uses a UUIDv7 (time-sortable);
 * there are no auto-increment ids in synced tables.
 *
 * Status: interfaces from prompt 01. Prompt 02 adds the UUIDv7 generator and the full set of
 * branded id types.
 */

declare const brand: unique symbol;

/** A nominal type: a `T` that only typed constructors can produce. */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** A lowercase RFC 9562 UUID version 7 string. */
export type Uuid = Brand<string, 'Uuid'>;

/** Creates ids. Injected everywhere ids are made, so tests can use a deterministic fake. */
export interface IdGenerator {
  /** Returns a new UUIDv7. */
  next(): Uuid;
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Returns true when `value` is a lowercase UUIDv7. */
export function isUuidV7(value: string): value is Uuid {
  return UUID_V7.test(value);
}
