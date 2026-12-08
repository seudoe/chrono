import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { chronoVitestConfig } from '@chrono/config/vitest';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

/**
 * Two kinds of test project (prompt 03 §11):
 * - `unit`: pure logic and component tests in jsdom (`*.test.ts[x]`)
 * - `stories:<theme>-<density>`: every story rendered in real Chromium in each of the four
 *   theme × density modes, running its play function (interaction test) and axe (any violation
 *   fails). Contrast problems that only show in one mode are caught there.
 */
const base = chronoVitestConfig({
  name: '@chrono/ui-kit',
  environment: 'jsdom',
  thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
});

const MODES = [
  { theme: 'light', density: 'compact' },
  { theme: 'dark', density: 'compact' },
  { theme: 'light', density: 'comfortable' },
  { theme: 'dark', density: 'comfortable' },
] as const;

// `include`/`exclude` belong to the unit project; the story projects take theirs from Storybook.
const { include, exclude, ...shared } = base.test;

/** A fresh object per project: vitest writes instance names into it. */
const browser = () => ({
  enabled: true,
  headless: true,
  provider: playwright({}),
  instances: [{ browser: 'chromium' as const }],
});

export default defineConfig({
  ...base,
  // Pre-bundle runtime dependencies so the browser runner never re-optimises mid-run (a reload
  // there loads a second React and every story fails).
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-aria-components',
      'lucide-react',
      'intl-messageformat',
      '@tanstack/react-virtual',
      'temporal-polyfill',
      'zod',
    ],
  },
  test: {
    ...shared,
    coverage: {
      ...shared.coverage,
      exclude: [
        ...(shared.coverage?.exclude ?? []),
        'src/**/*.stories.tsx',
        'src/**/*.generated.*',
        'src/**/*.d.ts',
      ],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: [...(include ?? []), 'tokens/**/*.test.ts'],
          exclude: exclude ?? [],
          setupFiles: ['./test/setup-unit.ts'],
        },
      },
      ...MODES.map(({ theme, density }) => ({
        extends: true as const,
        // `perf` stories assert timings, so they run alone in the `perf` project below.
        plugins: [
          storybookTest({ initialGlobals: { theme, density }, tags: { exclude: ['perf'] } }),
        ],
        test: { name: `stories:${theme}-${density}`, browser: browser() },
      })),
      {
        // Timing assertions (no long tasks, frame budgets) are only meaningful without four
        // browsers and coverage instrumentation competing for the CPU: `pnpm test:perf`.
        extends: true as const,
        plugins: [
          storybookTest({
            initialGlobals: { theme: 'light', density: 'compact' },
            tags: { include: ['perf'] },
          }),
        ],
        test: { name: 'perf', browser: browser() },
      },
    ],
  },
});
