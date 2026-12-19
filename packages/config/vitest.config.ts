import { defineConfig } from 'vitest/config';
import { synqroyVitestConfig } from './vitest/preset.js';

export default defineConfig(synqroyVitestConfig({ name: '@synqroy/config' }));
