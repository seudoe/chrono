/**
 * Error code registry (prompt 06 §3.5): a superset of core's `DomainError` codes. Codes are never
 * renamed or reused (prompt 01 §5.3).
 */
import { ERROR_CODES as CORE_ERROR_CODES } from '@synqroy/core';

export const PROTOCOL_ERROR_CODES = [
  'CAPABILITY_MISSING',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'NETWORK_ORIGIN_DENIED',
  'NETWORK_FAILED',
  'NETWORK_TIMEOUT',
  'AUTH_REQUIRED',
  'AUTH_FAILED',
  'PERMISSION_DENIED_BY_USER',
  'EXTENSION_DISABLED',
  'API_VERSION_UNSUPPORTED',
  'PROPOSAL_NOT_ENABLED',
  'METHOD_NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
  'TOO_MANY_REQUESTS_IN_FLIGHT',
  'CANCELLED',
  'AI_UNAVAILABLE',
  'AI_QUOTA_EXCEEDED',
  'AI_CAPABILITY_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ProtocolErrorCode = (typeof PROTOCOL_ERROR_CODES)[number];

export const RPC_ERROR_CODES = [...CORE_ERROR_CODES, ...PROTOCOL_ERROR_CODES] as const;
export type RpcErrorCode = (typeof RPC_ERROR_CODES)[number];

export interface ErrorInfo {
  readonly retryable: boolean;
  readonly description: string;
}

const RETRYABLE: ReadonlySet<string> = new Set([
  'RATE_LIMITED',
  'NETWORK_FAILED',
  'NETWORK_TIMEOUT',
  'TOO_MANY_REQUESTS_IN_FLIGHT',
  'AI_UNAVAILABLE',
  'REVISION_CONFLICT',
]);

export function isRpcErrorCode(value: unknown): value is RpcErrorCode {
  return typeof value === 'string' && (RPC_ERROR_CODES as readonly string[]).includes(value);
}

export function errorInfo(code: RpcErrorCode): ErrorInfo {
  return { retryable: RETRYABLE.has(code), description: code.toLowerCase().replaceAll('_', ' ') };
}

export interface RpcError {
  readonly code: RpcErrorCode;
  readonly message: string;
  readonly data?: Readonly<Record<string, unknown>> | undefined;
}
