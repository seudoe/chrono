/**
 * @kalends/backend: accounts, sync, files and the AI gateway (prompt 08). `server.ts` runs it.
 */

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@kalends/backend';

export { createServer, type Options } from './app.js';
export { loadConfig, type Config } from './config.js';
