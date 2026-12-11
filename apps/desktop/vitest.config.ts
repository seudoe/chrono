import { chronoVitestConfig } from '@chrono/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(
  chronoVitestConfig({
    name: '@chrono/desktop',
    // Shells that need a real Electron or browser (windows, tray, IPC wiring, React views). They are
    // covered by `pnpm e2e` against the packaged app; the logic behind them (data service, exchange,
    // scheduler, parsers) stays under the coverage gate.
    coverageExclude: [
      'src/renderer/**/*.tsx',
      'src/renderer/{actions,api,commands,editing,entries,i18n,queries,store,time,viewer}.ts',
      'src/main/{alerts,captureShell,dataClient,icon,protocol,router}.ts',
      'src/data/{entry,rpc,handlers}.ts',
      // Electron-only; exercised for real by test/attack.test.ts and test/runtime.test.ts.
      'src/extensions/{runtime,runtimeRunner,attackRunner,hostWindow,hostPreload,register,ipc}.ts',
      'src/extensions/host/**',
    ],
  }),
);
