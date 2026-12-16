import { kalendsVitestConfig } from '@kalends/config/vitest';
import { defineConfig } from 'vitest/config';

const config = kalendsVitestConfig({ name: '@kalends/ext-codeforces' });

// `kalends test` runs Vitest with --dir test/unit, so the pattern cannot start at the root.
export default defineConfig({ ...config, test: { ...config.test, include: ['**/*.test.ts'] } });
