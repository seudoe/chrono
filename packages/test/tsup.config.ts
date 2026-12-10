import { defineConfig } from 'tsup';

// Published package (decision J2): bundles the private packages, so it installs from npm alone.
const BUNDLED = /^@chrono\/(core|interop|config|host)(\/.*)?$/;

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  dts: { resolve: [BUNDLED] },
  sourcemap: true,
  clean: true,
  removeNodeProtocol: false,
  noExternal: [BUNDLED],
  external: ['libsql'],
  esbuildOptions(options) {
    options.conditions = ['@chrono/source'];
  },
});
