/**
 * Packages the built app with electron-builder (prompt 04 §13).
 *   pnpm package        installers for this OS
 *   pnpm package:dir    an unpacked app in release/ (fast; what the e2e check can launch)
 *
 * Set KALENDS_SERVER (or pass --server=<address>) to pack in the server the app talks to first,
 * for instance the address your friends reach it by. Without it the app uses the server on its
 * own computer.
 *
 * electron-builder cannot read pnpm's `catalog:` specs, and the workspace layout is not what it
 * expects, so the app is staged in `.stage/` with a resolved package.json holding only the
 * runtime dependencies that are not bundled (libsql's native module and electron-updater).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const stage = join(here, '.stage');
const dirOnly = process.argv.includes('--dir');
const serverArg = process.argv.find((a) => a.startsWith('--server='))?.slice('--server='.length);
const server = serverArg ?? process.env.KALENDS_SERVER;
if (server !== undefined && !/^https?:\/\//.test(server)) {
  throw new Error(`The server address must start with http:// or https://, not "${server}".`);
}

const workspace = readFileSync(join(here, '..', '..', 'pnpm-workspace.yaml'), 'utf8');
const catalog = Object.fromEntries(
  [...workspace.matchAll(/^ {2}'?([@\w./-]+)'?: ([\w.^~-]+)\s*$/gm)].map((m) => [m[1], m[2]]),
);
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const pin = (name) => {
  const v = catalog[name];
  if (v === undefined) throw new Error(`${name} is not in the pnpm catalog`);
  return v;
};

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const d of ['main', 'preload', 'data', 'extensions', 'renderer'])
  cpSync(join(here, 'dist', d), join(stage, 'dist', d), { recursive: true });
cpSync(join(here, 'electron-builder.yml'), join(stage, 'electron-builder.yml'));
cpSync(join(here, 'build'), join(stage, 'build'), { recursive: true });
mkdirSync(join(stage, 'scripts'), { recursive: true });
cpSync(join(here, 'scripts', 'fuses.cjs'), join(stage, 'scripts', 'fuses.cjs'));
writeFileSync(
  join(stage, 'package.json'),
  JSON.stringify(
    {
      name: 'kalends',
      productName: 'Kalends',
      version: pkg.version === '0.0.0' ? '0.1.0' : pkg.version,
      description: pkg.description,
      author: 'Kalends contributors',
      main: 'dist/main/index.cjs',
      ...(server === undefined ? {} : { kalends: { server: new URL(server).origin } }),
      dependencies: { libsql: pin('libsql'), 'electron-updater': pin('electron-updater') },
      devDependencies: { '@electron/fuses': pin('@electron/fuses') },
    },
    null,
    2,
  ),
);

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], stage);
const builder = join(here, 'node_modules', '.bin', 'electron-builder');
run(
  builder,
  [
    '--config',
    'electron-builder.yml',
    `-c.electronVersion=${pin('electron')}`,
    `-c.directories.output=${join(here, 'release')}`,
    ...(dirOnly ? ['--dir'] : []),
  ],
  stage,
);
rmSync(stage, { recursive: true, force: true });
