import { defineConfig } from 'vitest/config';
import { kalendsVitestConfig } from './vitest/preset.js';

export default defineConfig(kalendsVitestConfig({ name: '@kalends/config' }));
