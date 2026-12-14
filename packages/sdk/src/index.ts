/**
 * @chrono/sdk: write Kalends extensions.
 *
 * ```ts
 * import { time, type ExtensionContext } from '@chrono/sdk';
 *
 * export async function activate({ api }: ExtensionContext) {
 *   await api.items.create({ title: 'Hello', temporal: time.allDay('2026-01-26') });
 * }
 * ```
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@chrono/sdk';

export type { ChronoApi, FetchInit, FetchResponse, KeyValueStore, MessageLevel } from './api.js';
export type { ExtensionContext, ExtensionModule } from './context.js';
export type { Disposable, Event } from './emitter.js';
export { ChronoError, isChronoError, withRetry, type ChronoErrorCode } from './errors.js';
export { recurrence, time } from './time.js';
export type {
  Availability,
  BasicItem,
  Directory,
  FullItem,
  Instant,
  ItemInput,
  ItemPatch,
  PlainDate,
  Priority,
  ProjectedItem,
  QueryOptions,
  Recurrence,
  SemanticType,
  Session,
  Status,
  Temporal,
  UpsertEntry,
  UpsertResult,
  Zone,
} from './types.js';
