#!/usr/bin/env node
// Thin shell: all logic lives in main.ts, which is unit-tested. Excluded from coverage.
import { createInterface } from 'node:readline/promises';
import { main } from './main.js';

const lines = process.stdin.isTTY
  ? createInterface({ input: process.stdin, output: process.stdout })
  : undefined;

process.exitCode = await main(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
  ...(lines === undefined ? {} : { ask: (q: string) => lines.question(q) }),
});
lines?.close();
