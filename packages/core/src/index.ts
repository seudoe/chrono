/**
 * @chrono/core: pure domain logic. Explicit exports only (prompt 02 §2).
 * Status: scaffold from prompt 01 (result, ids, time interfaces). Prompt 02 implements the rest.
 */
export {
  ERROR_CODES,
  assertNever,
  domainError,
  err,
  invariant,
  isErrorCode,
  ok,
  type DomainError,
  type Err,
  type ErrorCode,
  type Ok,
  type Result,
} from './result/index.js';
export { isUuidV7, type Brand, type IdGenerator, type Uuid } from './ids/index.js';
export {
  isInstantString,
  isPlainDateString,
  type Clock,
  type IanaZone,
  type Instant,
  type PlainDate,
  type Window,
} from './time/index.js';
