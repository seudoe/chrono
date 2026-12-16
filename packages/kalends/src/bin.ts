#!/usr/bin/env node
// Thin shell: all logic lives in main.ts, which is unit-tested.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { main } from './main.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

const argv = process.argv.slice(2);
// Only `create-extension` asks questions; the other commands must not hold stdin.
const lines =
  argv[0] === 'create-extension' && process.stdin.isTTY
    ? createInterface({ input: process.stdin, output: process.stdout })
    : undefined;

process.exitCode = await main(
  argv,
  {
    stdout: process.stdout,
    stderr: process.stderr,
    cwd: process.cwd(),
    env: process.env,
    install: (folder) =>
      // One string, because npm on Windows is a .cmd file and needs the shell.
      spawnSync('npm install', { cwd: folder, stdio: 'inherit', shell: true }).status === 0,
    ...(lines === undefined ? {} : { ask: (q: string) => lines.question(q) }),
  },
  version,
);
lines?.close();
