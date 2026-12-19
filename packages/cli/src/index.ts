/**
 * @synqroy/cli: build, run, check and package extensions. The binary is `synqroy`.
 */
export { build, watch } from './build.js';
export { locateApp, type AppLocation } from './app.js';
export { COMMANDS, type Command } from './commands.js';
export { help, main } from './main.js';
export { pack, type Packaged } from './pack.js';
export { loadProject, ConfigSchema, type Config, type Project } from './project.js';
export { validate, type Validation } from './validate.js';
export { zip } from './zip.js';
export type { Diagnostic } from './checks.js';

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@synqroy/cli';
