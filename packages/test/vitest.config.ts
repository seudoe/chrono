import { kalendsVitestConfig } from '@kalends/config/vitest';
import { defineConfig, mergeConfig } from 'vitest/config';

// app.ts only does anything with the real app running; `appCommand` is its testable part.
export default mergeConfig(
  defineConfig(kalendsVitestConfig({ name: '@kalends/test' })),
  defineConfig({ test: { coverage: { exclude: ['src/app.ts'] } } }),
);
