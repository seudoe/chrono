import { kalendsVitestConfig } from '@kalends/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  kalendsVitestConfig({ name: '@kalends/marketplace-web', environment: 'node' }),
);
