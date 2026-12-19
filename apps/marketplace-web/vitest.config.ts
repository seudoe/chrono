import { synqroyVitestConfig } from '@synqroy/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  synqroyVitestConfig({ name: '@synqroy/marketplace-web', environment: 'node' }),
);
