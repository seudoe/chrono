/**
 * @synqroy/sync: the wire format, the merge rules and the device-side sync engine (prompt 08 §5).
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@synqroy/sync';

export {
  nextBatch,
  syncOnce,
  type LocalStore,
  type SyncSummary,
  type Transport,
} from './engine.js';
export { mergeOp, type FieldConflict, type Merged, type SyncView, type Write } from './merge.js';
export {
  ENTITY_TYPES,
  MAX_OPS_PER_PUSH,
  MAX_PULL_LIMIT,
  MAX_PUSH_BYTES,
  OperationSchema,
  PushRequestSchema,
  parseOperation,
  type Change,
  type Conflict,
  type PullPage,
  type PushResult,
  type PushStatus,
} from './wire.js';
