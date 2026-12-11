/** The shared extension code uses Node's global `Buffer`. */
import { Buffer } from './buffer.js';

(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
// The installer names its temporary folder after the process.
(globalThis as { process?: unknown }).process ??= { pid: 1, env: {} };
