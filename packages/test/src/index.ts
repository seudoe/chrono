/**
 * @kalends/test: test your extension against the same rules the app enforces.
 */
export { createMockContext } from './mock.js';
export type { Mock, MockHost, MockOptions, RpcLogEntry } from './mock.js';

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@kalends/test';
