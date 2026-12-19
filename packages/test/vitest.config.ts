import { synqroyVitestConfig } from '@synqroy/config/vitest';
import { defineConfig, mergeConfig } from 'vitest/config';

// app.ts only does anything with the real app running; `appCommand` is its testable part.
export default mergeConfig(
  defineConfig(synqroyVitestConfig({ name: '@synqroy/test' })),
  defineConfig({ test: { coverage: { exclude: ['src/app.ts'] } } }),
);
