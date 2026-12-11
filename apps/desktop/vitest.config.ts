import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  chronoVitestConfig({
    name: '@chrono/desktop',
    // Shells that need a real Electron (windows, tray, IPC wiring). They are
    // covered by `pnpm e2e` against the packaged app; the logic behind them lives
    // in @chrono/app and stays under the coverage gate.
    coverageExclude: [
      'src/renderer/main.tsx',
      'src/main/{alerts,captureShell,dataClient,icon,protocol,router}.ts',
      'src/data/entry.ts',
      // Electron-only; exercised for real by test/attack.test.ts and test/runtime.test.ts.
      'src/extensions/{runtime,runtimeRunner,attackRunner,hostWindow,hostPreload,register,ipc}.ts',
      'src/extensions/host/**',
    ],
  }),
);
