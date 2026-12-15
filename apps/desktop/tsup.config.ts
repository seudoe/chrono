import { defineConfig } from 'tsup';

/** Main, preload and the data service are bundled to CommonJS (sandboxed preloads require it). */
export default defineConfig({
  entry: {
    'main/index': 'src/main/index.ts',
    'preload/index': 'src/preload/index.ts',
    'preload/capture': 'src/preload/capture.ts',
    'data/entry': 'src/data/entry.ts',
    'extensions/hostPreload': 'src/extensions/hostPreload.ts',
    'extensions/attackRunner': 'src/extensions/attackRunner.ts',
    'extensions/runtimeRunner': 'src/extensions/runtimeRunner.ts',
  },
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  target: 'node22',
  platform: 'node',
  dts: false,
  sourcemap: true,
  clean: false,
  // The trusted bootstrap files are plain assets served by kalends-ext://<id>/__host/.
  onSuccess: 'node scripts/copy-host.mjs',
  external: ['electron', 'libsql'],
  noExternal: [/^@kalends\//, 'zod', 'drizzle-orm'],
  esbuildOptions(options) {
    options.conditions = ['@kalends/source', 'import', 'module'];
  },
});
