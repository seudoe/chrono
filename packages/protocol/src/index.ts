/**
 * @synqroy/protocol: the contract between Synqroy and every extension (prompt 06 §3). Manifest
 * schema, envelope, method catalogue, events, capabilities and error codes. Shared by the SDK,
 * the desktop host, the CLI and (later) the marketplace validator.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@synqroy/protocol';

// Stable error codes are part of the public SDK contract (prompt 01 §5.3). They are defined in
// @synqroy/core and bundled into this published package at build time (decision J2).
export { ERROR_CODES, isErrorCode, type DomainError, type ErrorCode } from '@synqroy/core';

export {
  API_VERSION,
  ENVELOPE_VERSION,
  SUPPORTED_MAJORS,
  compareSemVer,
  isValidRange,
  parseSemVer,
  satisfies,
  type SemVer,
} from './version.js';
export {
  CAPABILITIES,
  CAPABILITY_INFO,
  RESERVED_CAPABILITIES,
  type Capability,
  type CapabilityInfo,
  type RiskLevel,
} from './capabilities.js';
export {
  PROTOCOL_ERROR_CODES,
  RPC_ERROR_CODES,
  errorInfo,
  isRpcErrorCode,
  type ErrorInfo,
  type ProtocolErrorCode,
  type RpcError,
  type RpcErrorCode,
} from './errors.js';
export {
  CancelSchema,
  ErrorBodySchema,
  ErrorResponseSchema,
  EventSchema,
  MAX_MESSAGE_BYTES,
  RequestSchema,
  ResponseSchema,
  errorResponse,
  eventMessage,
  isPlainJson,
  okResponse,
  parseInbound,
  type CancelMessage,
  type ErrorResponse,
  type EventMessage,
  type Inbound,
  type ParsedInbound,
  type Request,
  type Response,
} from './envelope.js';
export {
  ItemInputSchema,
  ItemPatchSchema,
  QueryOptionsSchema,
  UpsertManyResultSchema,
  ProvidedEventSchema,
  ProvidedResultSchema,
  type ProvidedEvent,
  type ProvidedResult,
  type ItemInput,
  type ItemPatch,
  type QueryOptions,
  type UpsertManyResult,
} from './dto.js';
export {
  ACTIVATION_EVENT,
  EXTENSION_ID,
  ICON_NAMES,
  MANIFEST_LIMITS,
  ManifestSchema,
  RESERVED_STATUS_PREFIXES,
  parseOrigin,
  validateManifest,
  wildcardMatches,
  type Manifest,
  type ManifestIssue,
  type ManifestResult,
  type ValidateOptions,
} from './manifest.js';
export {
  METHODS,
  RESERVED_NAMESPACES,
  isMethodName,
  methodDef,
  type MethodDef,
  type MethodName,
  type RateClass,
} from './methods.js';
export { EVENTS, isEventName, type EventName } from './events.js';
export { aboutOf, type ExtensionAbout } from './about.js';
