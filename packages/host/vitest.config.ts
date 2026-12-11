import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  chronoVitestConfig({
    name: '@chrono/host',
    // Exercised through a real database in apps/desktop (extData, service) and by @chrono/test.
    coverageExclude: [
      'src/nodeTransport.ts',
      // Tested with hostile packages in apps/desktop and apps/backend.
      'src/{archive,intake}.ts',
      'src/{db,migrations,store,pipeline,queries,authorize,extData,extPrefs,uiTypes,fixtures,mocks}.ts',
    ],
  }),
);
