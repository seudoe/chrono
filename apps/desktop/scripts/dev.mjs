/**
 * Development loop: rebuilds main, preload, data service and renderer on every source change
 * (including the workspace packages) and restarts Electron once the build settles.
 *
 *   pnpm --filter @synqroy/desktop dev:app
 *
 * Extra arguments go to Electron (default profile: dev), e.g. `-- --profile=scratch`.
 */
import { spawn, spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron');
const args = process.argv.slice(2);
const electronArgs = [
  '.',
  ...(args.some((a) => a.startsWith('--profile')) ? args : ['--profile=dev', ...args]),
];
const shell = process.platform === 'win32';

const run = (cmd, a) => spawn(cmd, a, { cwd: root, stdio: 'inherit', shell });

// One full build first so Electron never starts on a stale or half-written dist.
console.log('[dev] building once…');
if (spawnSync('pnpm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell }).status !== 0)
  console.log('[dev] first build failed; fix the error and save a file, the watchers will retry');

const watchers = [
  run('pnpm', ['exec', 'tsup', '--watch']),
  run('pnpm', ['exec', 'vite', 'build', '--watch']),
];

let app;
let timer;
let restarting = false;
const start = () => {
  console.log('[dev] starting Electron');
  app = spawn(electron, electronArgs, { cwd: root, stdio: 'inherit' });
  app.on('exit', () => {
    if (!restarting) {
      watchers.forEach((w) => w.kill());
      process.exit(0);
    }
  });
};
const restart = () => {
  restarting = true;
  const launch = () => {
    restarting = false;
    start();
  };
  if (app && app.exitCode === null) {
    app.once('exit', launch);
    app.kill();
  } else launch();
};

// Restart when the build output has been quiet for a moment (vite empties its folder first).
watch(join(root, 'dist'), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(restart, 900);
});
start();

const stop = () => {
  watchers.forEach((w) => w.kill());
  restarting = true;
  app?.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
