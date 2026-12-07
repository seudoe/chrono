import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  chronoVitestConfig({ name: '@chrono/core', thresholds: { branches: 95, lines: 95 } }),
);
