/**
 * @kalends/sdk: write Kalends extensions.
 *
 * ```ts
 * import { time, type ExtensionContext } from '@kalends/sdk';
 *
 * export async function activate({ api }: ExtensionContext) {
 *   await api.items.create({ title: 'Hello', temporal: time.allDay('2026-01-26') });
 * }
 * ```
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@kalends/sdk';

export type { KalendsApi, FetchInit, FetchResponse, KeyValueStore, MessageLevel } from './api.js';
export type { ExtensionContext, ExtensionModule } from './context.js';
export type { Disposable, Event } from './emitter.js';
export { KalendsError, isKalendsError, withRetry, type KalendsErrorCode } from './errors.js';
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
  ProvidedEvent,
  ProvidedResult,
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
