// @ts-check
/**
 * Shared Vitest preset (prompt 01 §4/§7). Each package's vitest.config.ts calls
 * `kalendsVitestConfig(...)`.
 *
 * - Resolves workspace packages to their TypeScript sources through the `@kalends/source`
 *   export condition, so tests never need a prior build.
 * - `*.security.test.ts` files are excluded here and run by the repo-level security project
 *   (vitest.security.config.js), which CI always runs.
 * - Coverage thresholds: 85% lines by default; core passes stricter numbers.
 */
import { defaultClientConditions, defaultServerConditions } from 'vite';

export const SOURCE_CONDITION = '@kalends/source';

/** Test files that belong to the separate `@security` project. */
export const SECURITY_TEST_GLOB = '**/*.security.test.{ts,tsx}';

/**
 * @param {{
 *   name: string,
 *   environment?: 'node' | 'jsdom',
 *   thresholds?: { lines?: number, branches?: number, functions?: number, statements?: number },
 *   setupFiles?: string[],
 *   coverageExclude?: string[],
 * }} options
 * @returns {import('vite').UserConfig & { test: import('vitest/node').InlineConfig }}
 */
export function kalendsVitestConfig(options) {
  const {
    name,
    environment = 'node',
    thresholds = { lines: 85 },
    setupFiles = [],
    coverageExclude = [],
  } = options;
  return {
    resolve: { conditions: [SOURCE_CONDITION, ...defaultClientConditions] },
    ssr: { resolve: { conditions: [SOURCE_CONDITION, ...defaultServerConditions] } },
    test: {
      name,
      environment,
      setupFiles,
      // CI runs many packages in parallel; heavy property tests can be CPU-starved well past the 5 s default.
      testTimeout: 30_000,
      include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
      exclude: ['**/node_modules/**', '**/dist/**', SECURITY_TEST_GLOB, '**/*.e2e.test.{ts,tsx}'],
      // Fixed zone so nothing depends on the machine's local time; tests that need other zones
      // pass an explicit IANA zone to the fake Clock (§7).
      env: { TZ: 'UTC' },
      restoreMocks: true,
      unstubEnvs: true,
      unstubGlobals: true,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        // index.ts files only re-export; bin.ts files are thin process shells over a tested main().
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/**/*.d.ts',
          'src/**/index.ts',
          'src/**/types.ts',
          'src/bin.ts',
          ...coverageExclude,
        ],
        reporter: ['text-summary', 'lcov'],
        thresholds,
      },
    },
  };
}
