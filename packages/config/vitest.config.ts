import { defineConfig } from 'vitest/config';
import { chronoVitestConfig } from './vitest/preset.js';

export default defineConfig(chronoVitestConfig({ name: '@chrono/config' }));
