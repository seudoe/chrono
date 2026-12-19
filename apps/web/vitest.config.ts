import { synqroyVitestConfig } from '@synqroy/config/vitest';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const base = synqroyVitestConfig({
  name: '@synqroy/web',
  // The start-up wiring and DOM helpers need a real browser; they are checked there.
  coverageExclude: ['src/{main,boot,screens,shell,worker,hostFrame}.ts', 'src/platform/install.ts'],
});

export default defineConfig({
  ...base,
  resolve: {
    ...base.resolve,
    // As in the build: the data rules run on the browser's database.
    alias: [
      {
        find: /^@synqroy\/host\/db$/,
        replacement: fileURLToPath(new URL('src/platform/db.ts', import.meta.url)),
      },
    ],
  },
});
