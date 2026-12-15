/**
 * Runs the backend's server tests on Postgres instead of SQLite: each test server gets its own
 * in-process Postgres engine (PGlite) behind a socket. Slower than the normal run, so it is its own
 * command: `pnpm --filter @kalends/backend test:pg`.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync(
  'pnpm',
  [
    'exec',
    'vitest',
    'run',
    '--exclude',
    'src/storage/**',
    '--hookTimeout',
    '120000',
    '--testTimeout',
    '120000',
    '--maxWorkers',
    '2',
  ],
  {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, KALENDS_TEST_PG: '1', SIM_RUNS: process.env.SIM_RUNS ?? '20' },
  },
);
process.exit(result.status ?? 1);
