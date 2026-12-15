import { kalendsVitestConfig } from '@kalends/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  kalendsVitestConfig({ name: '@kalends/core', thresholds: { branches: 95, lines: 95 } }),
);
