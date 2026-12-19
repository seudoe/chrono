import { defineConfig } from 'vitest/config';

/**
 * `vitest bench` reports for the BUILT package (`dist`, what ships): `@synqroy/core` resolves
 * through its default export condition, not `@synqroy/source`. `pnpm bench` runs this, then the
 * budget gate bench/budgets.mjs (decision N16). Not part of `pnpm test`.
 */
export default defineConfig({
  test: {
    name: '@synqroy/core:bench',
    include: [],
    benchmark: { include: ['bench/**/*.bench.ts'] },
    testTimeout: 120_000,
  },
});
