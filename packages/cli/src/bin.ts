#!/usr/bin/env node
// Thin shell: all logic lives in main.ts, which is unit-tested. Excluded from coverage.
import { main } from './main.js';

process.exitCode = await main(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
  env: process.env,
});
