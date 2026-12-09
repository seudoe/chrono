import { defineConfig } from 'tsup';

/** Main, preload and the data service are bundled to CommonJS (sandboxed preloads require it). */
export default defineConfig({
  entry: {
    'main/index': 'src/main/index.ts',
    'preload/index': 'src/preload/index.ts',
    'data/entry': 'src/data/entry.ts',
  },
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  target: 'node22',
  platform: 'node',
  dts: false,
  sourcemap: true,
  clean: false,
  external: ['electron', 'libsql'],
  noExternal: [/^@chrono\//, 'zod', 'drizzle-orm'],
  esbuildOptions(options) {
    options.conditions = ['@chrono/source', 'import', 'module'];
  },
});
