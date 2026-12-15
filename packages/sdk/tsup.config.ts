import { defineConfig } from 'tsup';

// Published package (decision J2): bundles @kalends/core, @kalends/interop and @kalends/config so it
// never depends on a private package at install time. CI verifies the packed tarball.
const BUNDLED = /^@kalends\/(core|interop|config)(\/.*)?$/;

export default defineConfig({
  entry: ['src/index.ts', 'src/runtime.ts', 'src/view.ts', 'src/manifest.ts', 'src/testing.ts'],
  format: ['esm'],
  target: 'es2023',
  platform: 'neutral',
  dts: { resolve: [BUNDLED] },
  sourcemap: true,
  clean: true,
  noExternal: [BUNDLED],
  esbuildOptions(options) {
    options.conditions = ['@kalends/source'];
  },
});
