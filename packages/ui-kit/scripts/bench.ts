/**
 * `pnpm bench`: the `perf` story project alone, against React's production build (decision
 * N28). NODE_ENV must be set before Vitest starts: Vite reads it to pick production JSX and
 * React's production bundle, and Vitest only defaults it to "test" when unset.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Vitest's CLI entry is not an export of the package; locate it next to its package.json.
const require = createRequire(import.meta.url);
const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');

const result = spawnSync(
  process.execPath,
  [vitest, 'run', '--project=perf', ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  },
);
process.exit(result.status ?? 1);
