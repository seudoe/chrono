#!/usr/bin/env node
// Thin shell: all logic lives in main.ts, which is unit-tested. Excluded from coverage.
import { main } from './main.js';

process.exitCode = main(process.argv.slice(2), process.stderr);
