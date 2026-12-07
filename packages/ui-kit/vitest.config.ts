import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(chronoVitestConfig({ name: '@chrono/ui-kit', environment: 'node' }));
