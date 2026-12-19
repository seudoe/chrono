import { synqroyVitestConfig } from '@synqroy/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  synqroyVitestConfig({ name: '@synqroy/core', thresholds: { branches: 95, lines: 95 } }),
);
