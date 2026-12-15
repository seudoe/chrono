// @ts-check
/**
 * The `@security` Vitest project (prompt 01 §6): adversarial tests for security-sensitive
 * modules, in files named `*.security.test.ts`. Package test runs exclude these files; CI always
 * runs this project (`pnpm test:security`).
 */
import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['@kalends/source', ...defaultClientConditions] },
  ssr: { resolve: { conditions: ['@kalends/source', ...defaultServerConditions] } },
  test: {
    name: '@security',
    include: [
      'packages/*/src/**/*.security.test.{ts,tsx}',
      'apps/*/src/**/*.security.test.{ts,tsx}',
    ],
    env: { TZ: 'UTC' },
    restoreMocks: true,
  },
});
