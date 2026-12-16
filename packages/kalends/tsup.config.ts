import { defineConfig } from 'tsup';

// The one package extension authors install. Every workspace package it is made of is bundled in,
// so nothing else of ours has to be on npm.
const BUNDLED = /^(@kalends\/|create-kalends-extension$)/;
const shared = {
  format: ['esm' as const],
  dts: {
    resolve: [BUNDLED],
    // The declaration bundler does not read "exports", so the subpaths are spelled out.
    compilerOptions: {
      paths: {
        '@kalends/sdk': ['../sdk/src/index.ts'],
        '@kalends/sdk/*': ['../sdk/src/*.ts'],
        '@kalends/test': ['../test/src/index.ts'],
        '@kalends/eslint-plugin': ['../eslint-plugin/src/index.ts'],
        '@kalends/test/app': ['../test/src/app.ts'],
        '@kalends/host/*': ['../host/src/*.ts'],
      },
    },
  },
  noExternal: [BUNDLED],
  esbuildOptions(options: { conditions?: string[] }) {
    options.conditions = ['@kalends/source'];
  },
};

export default defineConfig([
  {
    ...shared,
    // On its own in dist/sdk: this code ships inside people's extensions, and the CLI's checks
    // recognise it by that folder.
    entry: ['src/sdk/index.ts', 'src/sdk/runtime.ts', 'src/sdk/view.ts', 'src/sdk/manifest.ts'],
    outDir: 'dist/sdk',
    target: 'es2023',
    platform: 'neutral',
  },
  {
    ...shared,
    entry: {
      bin: 'src/bin.ts',
      eslint: 'src/eslint.ts',
      'test/index': 'src/test/index.ts',
      'test/app': 'src/test/app.ts',
    },
    outDir: 'dist',
    target: 'node22',
    platform: 'node',
    removeNodeProtocol: false,
    external: ['libsql', 'playwright'],
  },
]);
