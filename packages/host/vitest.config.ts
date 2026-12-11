import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  chronoVitestConfig({
    name: '@chrono/host',
    // Exercised through a real database in apps/desktop (extData, service) and by @chrono/test.
    coverageExclude: [
      'src/nodeTransport.ts',
      'src/{db,migrations,store,pipeline,queries,authorize,extData,extPrefs,uiTypes,fixtures,mocks}.ts',
    ],
  }),
);
