import { synqroyVitestConfig } from '@synqroy/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  synqroyVitestConfig({
    name: '@synqroy/host',
    // Exercised through a real database in apps/desktop (extData, service) and by @synqroy/test.
    coverageExclude: [
      'src/nodeTransport.ts',
      // Tested with hostile packages in apps/desktop and apps/backend.
      'src/{archive,intake}.ts',
      'src/{db,migrations,store,pipeline,provided,queries,authorize,extData,extPrefs,uiTypes,fixtures,mocks}.ts',
    ],
  }),
);
