import { PACKAGE_NAME } from './index.js';

/** Where CLI output goes; injected so tests don't touch the real process streams. */
export interface Output {
  write(text: string): void;
}

/**
 * Runs the command with `args` and returns the exit code. Placeholder: implemented in prompt 07.
 */
export function main(_args: readonly string[], stderr: Output): number {
  stderr.write(`${PACKAGE_NAME}: not implemented yet (prompt 07).\n`);
  return 1;
}
