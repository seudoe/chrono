/**
 * Identifiers (prompt 01 §4, prompt 02 §2). Every synced row uses a UUIDv7 (RFC 9562): the first
 * 48 bits are Unix milliseconds, so ids sort by creation time. There are no auto-increment ids
 * in synced tables.
 *
 * Time and randomness are injected (prompt 01 §5.2): apps pass `crypto.getRandomValues` and the
 * system clock; tests use {@link createSequentialIdGenerator}.
 */

declare const brand: unique symbol;

/** A nominal type: a `T` that only typed constructors can produce. */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** A lowercase RFC 9562 UUID version 7 string. */
export type Uuid = Brand<string, 'Uuid'>;

/** Branded id types. Their runtime value is a {@link Uuid}. */
export type ItemId = Uuid & Brand<string, 'ItemId'>;
export type DirectoryId = Uuid & Brand<string, 'DirectoryId'>;
export type AlertId = Uuid & Brand<string, 'AlertId'>;
export type GrantId = Uuid & Brand<string, 'GrantId'>;
export type UserId = Uuid & Brand<string, 'UserId'>;
export type GroupId = Uuid & Brand<string, 'GroupId'>;
export type DeviceId = Uuid & Brand<string, 'DeviceId'>;
export type OpId = Uuid & Brand<string, 'OpId'>;
export type OpGroupId = Uuid & Brand<string, 'OpGroupId'>;
export type SavedViewId = Uuid & Brand<string, 'SavedViewId'>;
export type VirtualFolderId = Uuid & Brand<string, 'VirtualFolderId'>;
export type ImportBatchId = Uuid & Brand<string, 'ImportBatchId'>;
export type ConflictId = Uuid & Brand<string, 'ConflictId'>;

/**
 * An installation id is the **extension id** `publisher.name` within a user's account (decision
 * K5), not a UUID, so grants and `managedBy` mean the same on every synced device.
 */
export type InstallationId = Brand<string, 'InstallationId'>;

/** Creates ids. Injected everywhere ids are made. */
export interface IdGenerator {
  /** Returns a new UUIDv7, strictly greater than every id this generator returned before. */
  next(): Uuid;
}

/** Typed constructors: a fresh id of each kind. */
export const newItemId = (gen: IdGenerator): ItemId => gen.next() as ItemId;
export const newDirectoryId = (gen: IdGenerator): DirectoryId => gen.next() as DirectoryId;
export const newAlertId = (gen: IdGenerator): AlertId => gen.next() as AlertId;
export const newGrantId = (gen: IdGenerator): GrantId => gen.next() as GrantId;
export const newOpId = (gen: IdGenerator): OpId => gen.next() as OpId;
export const newOpGroupId = (gen: IdGenerator): OpGroupId => gen.next() as OpGroupId;
export const newConflictId = (gen: IdGenerator): ConflictId => gen.next() as ConflictId;
export const newImportBatchId = (gen: IdGenerator): ImportBatchId => gen.next() as ImportBatchId;
export const newSavedViewId = (gen: IdGenerator): SavedViewId => gen.next() as SavedViewId;
export const newVirtualFolderId = (gen: IdGenerator): VirtualFolderId =>
  gen.next() as VirtualFolderId;

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Returns true when `value` is a lowercase UUIDv7. */
export function isUuidV7(value: string): value is Uuid {
  return UUID_V7.test(value);
}

/** Extracts the creation time (Unix ms) encoded in a UUIDv7. */
export function uuidV7Timestamp(id: Uuid): number {
  return Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

const EXTENSION_ID = /^[a-z0-9][a-z0-9-]{0,63}\.[a-z0-9][a-z0-9-]{0,63}$/;

/** Returns true for a valid extension / installation id, `publisher.name` (lowercase). */
export function isInstallationId(value: string): value is InstallationId {
  return EXTENSION_ID.test(value);
}

export interface UuidV7Deps {
  /** Current Unix time in milliseconds. */
  readonly nowMs: () => number;
  /** Fills and returns `n` cryptographically random bytes. */
  readonly randomBytes: (n: number) => Uint8Array;
}

const hex = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
};

/** Reads one byte; throws RangeError if `bytes` is too short (a broken randomBytes is a programmer bug). */
const byteAt = (bytes: Uint8Array, i: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint8(i);

function format(ms: number, counter: number, rand: Uint8Array): Uuid {
  const bytes = new Uint8Array(16);
  // 48-bit big-endian timestamp
  let t = ms;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = t % 256;
    t = Math.floor(t / 256);
  }
  // version 7 + 12-bit counter (RFC 9562 §6.2 method 1: fixed-length dedicated counter in rand_a)
  bytes[6] = 0x70 | ((counter >> 8) & 0x0f);
  bytes[7] = counter & 0xff;
  // variant 10 + 62 random bits
  bytes[8] = 0x80 | (byteAt(rand, 0) & 0x3f);
  for (let i = 9; i < 16; i++) bytes[i] = byteAt(rand, i - 8);
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` as Uuid;
}

/**
 * A monotonic UUIDv7 generator. Within one millisecond a 12-bit counter (seeded randomly in its
 * lower half) increments; if it overflows, or the clock goes backwards, the generator keeps
 * using the last timestamp plus one, so ids never go backwards and never repeat.
 */
export function createUuidV7Generator(deps: UuidV7Deps): IdGenerator {
  let lastMs = -1;
  let counter = 0;
  return {
    next: () => {
      let ms = deps.nowMs();
      if (ms > lastMs) {
        lastMs = ms;
        counter = byteAt(deps.randomBytes(1), 0) & 0x7f; // leave headroom: start in the lower half
      } else {
        ms = lastMs;
        counter += 1;
        if (counter > 0xfff) {
          lastMs += 1;
          ms = lastMs;
          counter = 0;
        }
      }
      return format(ms, counter, deps.randomBytes(8));
    },
  };
}

/**
 * A deterministic generator for tests: valid, strictly increasing UUIDv7s starting at
 * `startMs` (default 2026-01-01T00:00:00Z), one millisecond apart.
 */
export function createSequentialIdGenerator(startMs = 1_767_225_600_000): IdGenerator {
  let n = 0;
  return {
    next: () => {
      const ms = startMs + n;
      const rand = new Uint8Array(8);
      let x = n;
      for (let i = 7; i >= 0; i--) {
        rand[i] = x % 256;
        x = Math.floor(x / 256);
      }
      n += 1;
      return format(ms, 0, rand);
    },
  };
}
