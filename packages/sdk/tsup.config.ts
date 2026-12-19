import { defineConfig } from 'tsup';

// Published package (decision J2): bundles @synqroy/core, @synqroy/interop and @synqroy/config so it
// never depends on a private package at install time. CI verifies the packed tarball.
const BUNDLED = /^@synqroy\/(core|interop|config)(\/.*)?$/;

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
    options.conditions = ['@synqroy/source'];
  },
});
