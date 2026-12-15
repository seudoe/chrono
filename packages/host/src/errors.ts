import { domainError, type DomainError, type Result } from '@kalends/core';
import type { RpcErrorCode } from '@kalends/protocol';

/** An error with a code from the protocol registry (core codes plus `CAPABILITY_MISSING`…). */
export type ExtError = DomainError<RpcErrorCode>;
export type ExtResult<T> = Result<T, ExtError>;

export const extError = (
  code: RpcErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): ExtError => domainError(code, message, details);
