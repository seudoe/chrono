/**
 * @chrono/protocol: RPC message schemas shared by the SDK and the extension host.
 *
 * Status: scaffold from prompt 01. Prompt 06 defines the message schemas.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@chrono/protocol';

// Stable error codes are part of the public SDK contract (prompt 01 §5.3). They are defined in
// @chrono/core and bundled into this published package at build time (decision J2).
export { ERROR_CODES, isErrorCode, type DomainError, type ErrorCode } from '@chrono/core';
