/**
 * The commands (prompt 07 §3.1). Their definitions also produce `--help` and the CLI reference.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { API_VERSION, satisfies } from '@kalends/protocol';
import { checkVersion, launch, locateApp, type AppLocation, type Launch } from './app.js';
import { build, watch, type Watcher } from './build.js';
import { CliError, kb, line, type Io } from './output.js';
import { pack } from './pack.js';
import { loadManifest, loadProject, requireManifest, type Project } from './project.js';
import { DEFAULT_SERVER, login, publish } from './publish.js';
import { exitCodeFor, formatDiagnostic, validate } from './validate.js';
import { VERSION } from './version.js';

export interface Option {
  readonly name: string;
  /** Takes a value, shown in help as `--name <value>`. */
  readonly value?: string;
  readonly help: string;
}

export interface Args {
  readonly positional: readonly string[];
  readonly flags: ReadonlyMap<string, string | true>;
}

export interface Context extends Io {
  readonly args: Args;
  /** Replaced in tests. */
  readonly launch?: Launch;
  /** Ends `dev` in tests, in place of Ctrl+C. */
  readonly signal?: AbortSignal;
}

export interface Command {
  readonly name: string;
  readonly summary: string;
  readonly usage?: string;
  readonly options: readonly Option[];
  run(ctx: Context): Promise<number>;
}

const flag = (ctx: Context, name: string): string | undefined => {
  const v = ctx.args.flags.get(name);
  return typeof v === 'string' ? v : undefined;
};
const on = (ctx: Context, name: string): boolean => ctx.args.flags.has(name);

const project = (ctx: Context): Project => loadProject(ctx.cwd, ctx.env);

const findApp = (ctx: Context, p: Project): AppLocation =>
  locateApp({
    flag: flag(ctx, 'app'),
    configured: p.config.appPath,
    env: ctx.env,
    from: p.root,
  });

const APP: Option = { name: 'app', value: 'path', help: 'The Kalends app to use.' };
const PROFILE: Option = { name: 'profile', value: 'name', help: 'Development profile name.' };

const profileOf = (ctx: Context, p: Project): string => {
  const name = flag(ctx, 'profile') ?? p.config.devProfile;
  if (!/^[\w-]{1,40}$/.test(name))
    throw new CliError('A profile name uses letters, digits, - and _.');
  return name;
};

const exited = (child: ReturnType<Launch>): Promise<number> =>
  new Promise((done, fail) => {
    child.on('error', (e) => {
      fail(new CliError(`The app could not be started: ${e.message}`));
    });
    child.on('exit', (code) => {
      done(code ?? 0);
    });
  });

const untilStopped = (signal: AbortSignal | undefined): Promise<void> =>
  new Promise((done) => {
    if (signal?.aborted === true) done();
    signal?.addEventListener('abort', () => {
      done();
    });
    for (const s of ['SIGINT', 'SIGTERM'] as const) {
      process.once(s, () => {
        done();
      });
    }
  });

const devCommand: Command = {
  name: 'dev',
  summary: 'Build on every change and run your extension in a separate development window.',
  options: [
    { name: 'no-launch', help: 'Only build and watch.' },
    APP,
    PROFILE,
    { name: 'port', value: 'number', help: 'Debugger port (default 9333).' },
    { name: 'seed', value: 'file', help: 'Test data for a new profile.' },
    { name: 'clean-profile', help: 'Start from an empty profile.' },
  ],
  async run(ctx) {
    const p = project(ctx);
    const manifest = requireManifest(p.root, { dev: true });
    const app = on(ctx, 'no-launch') ? undefined : findApp(ctx, p);
    if (app !== undefined) checkVersion(app, manifest.engines.kalends);
    const port = Number(flag(ctx, 'port') ?? p.config.debugPort);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new CliError('--port is a number from 1024 to 65535.');
    }

    let first: (() => void) | undefined;
    const built = new Promise<void>((done) => {
      first = done;
    });
    const watcher: Watcher = await watch(p, (text) => {
      line(ctx.stdout, text);
      if (text.startsWith('[kalends] build finished')) first?.();
    });
    try {
      await built;
      if (app === undefined) {
        await untilStopped(ctx.signal);
        return 0;
      }
      const seed = flag(ctx, 'seed') ?? p.config.seed;
      const args = [
        `--extensionDevelopmentPath=${p.root}`,
        `--profile=${profileOf(ctx, p)}`,
        `--remote-debugging-port=${String(port)}`,
        ...(existsSync(resolve(p.root, seed)) ? [`--seed=${resolve(p.root, seed)}`] : []),
        ...(on(ctx, 'clean-profile') ? ['--clean-profile'] : []),
      ];
      const child = (ctx.launch ?? launch)(app, args);
      line(ctx.stdout, `[kalends] app started; debugger on http://127.0.0.1:${String(port)}`);
      line(ctx.stdout, '[kalends] other editors: open chrome://inspect in a Chromium browser');
      const code = await Promise.race([
        exited(child),
        untilStopped(ctx.signal).then(() => {
          child.kill();
          return 0;
        }),
      ]);
      return code;
    } finally {
      await watcher.dispose();
    }
  },
};

const buildCommand: Command = {
  name: 'build',
  summary: 'Production build into dist/.',
  options: [],
  async run(ctx) {
    const p = project(ctx);
    requireManifest(p.root);
    const { metafile } = await build(p, { production: true });
    for (const [file, info] of Object.entries(metafile.outputs)) {
      if (!file.endsWith('.map')) line(ctx.stdout, `${file}  ${kb(info.bytes)}`);
    }
    line(ctx.stdout, p.ui === undefined ? 'Built.' : 'Built the extension and its views.');
    return 0;
  },
};

const validateCommand: Command = {
  name: 'validate',
  summary: 'Check the manifest and the code the way the app will.',
  options: [
    { name: 'strict', help: 'Warnings fail too (exit code 2).' },
    { name: 'json', help: 'Machine-readable output.' },
    { name: 'no-types', help: 'Skip the TypeScript check.' },
  ],
  async run(ctx) {
    const p = project(ctx);
    const result = await validate(p, { types: !on(ctx, 'no-types') });
    const code = exitCodeFor(result.diagnostics, on(ctx, 'strict'));
    if (on(ctx, 'json')) {
      line(
        ctx.stdout,
        JSON.stringify(
          { ok: code === 0, bundleBytes: result.bundleBytes, diagnostics: result.diagnostics },
          null,
          2,
        ),
      );
      return code;
    }
    for (const d of result.diagnostics) line(ctx.stdout, formatDiagnostic(d));
    const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
    line(
      ctx.stdout,
      result.diagnostics.length === 0
        ? `No problems. Bundle: ${kb(result.bundleBytes)}.`
        : `${String(errors)} errors, ${String(result.diagnostics.length - errors)} warnings.`,
    );
    return code;
  },
};

const packageCommand: Command = {
  name: 'package',
  summary: 'Build, validate strictly and write <name>-<version>.chx.',
  options: [
    { name: 'allow-warnings', help: 'Package even with warnings.' },
    { name: 'out', value: 'file', help: 'Where to write the package.' },
    { name: 'no-types', help: 'Skip the TypeScript check.' },
  ],
  async run(ctx) {
    const out = flag(ctx, 'out');
    const result = await pack(project(ctx), {
      strict: !on(ctx, 'allow-warnings'),
      types: !on(ctx, 'no-types'),
      ...(out === undefined ? {} : { out }),
    });
    for (const e of result.entries) line(ctx.stdout, `  ${kb(e.bytes).padStart(10)}  ${e.path}`);
    line(ctx.stdout, `${result.file}  ${kb(result.bytes)}`);
    line(ctx.stdout, `sha256 ${result.sha256}`);
    return 0;
  },
};

/** The script that starts Vitest as installed in the project. */
function vitestBin(root: string): string {
  try {
    const require = createRequire(join(root, 'package.json'));
    return join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
  } catch {
    throw new CliError('Vitest is not installed. Run: npm install -D vitest');
  }
}

const testCommand: Command = {
  name: 'test',
  summary: 'Run your unit tests. Add --driver or --ui to test in the real app.',
  options: [
    { name: 'unit', help: 'Only test/unit.' },
    { name: 'driver', help: 'Only test/driver.' },
    { name: 'ui', help: 'Only test/ui.' },
    { name: 'headless', help: 'Hide the app window during driver and UI tests.' },
    { name: 'update-snapshots', help: 'Rewrite snapshots.' },
    APP,
  ],
  async run(ctx) {
    const p = project(ctx);
    const asked = (['unit', 'driver', 'ui'] as const).filter((k) => on(ctx, k));
    // Tests in the real app open it, so they only run when asked for.
    const kinds = (asked.length > 0 ? asked : (['unit'] as const)).filter((k) => {
      const there = existsSync(join(p.root, 'test', k));
      if (!there && asked.length > 0) throw new CliError(`There is no test/${k} folder.`);
      return there;
    });
    if (kinds.length === 0) throw new CliError('No tests: add files under test/unit.');
    const bin = vitestBin(p.root);
    const env: NodeJS.ProcessEnv = { ...ctx.env };
    if (kinds.some((k) => k !== 'unit')) {
      const app = findApp(ctx, p);
      checkVersion(app, requireManifest(p.root, { dev: true }).engines.kalends);
      env.KALENDS_APP_PATH = app.path;
      env.KALENDS_EXTENSION_PATH = p.root;
      if (on(ctx, 'headless')) env.KALENDS_HEADLESS = '1';
      await build(p, { production: false });
    }
    for (const kind of kinds) {
      line(ctx.stdout, `[kalends] ${kind} tests`);
      const run = spawnSync(
        process.execPath,
        [
          bin,
          'run',
          '--dir',
          `test/${kind}`,
          // One app window at a time.
          ...(kind === 'unit' ? [] : ['--no-file-parallelism', '--testTimeout=60000']),
          ...(on(ctx, 'update-snapshots') ? ['--update'] : []),
        ],
        { cwd: p.root, env, stdio: 'inherit' },
      );
      if (run.status !== 0) return run.status ?? 1;
    }
    return 0;
  },
};

const portFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer();
    server.once('error', () => {
      done(false);
    });
    server.listen(port, '127.0.0.1', () => {
      server.close(() => {
        done(true);
      });
    });
  });

const versionOf = (root: string, name: string): string | undefined => {
  let dir = root;
  for (;;) {
    const file = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(file)) {
      return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version;
    }
    if (dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
};

const doctorCommand: Command = {
  name: 'doctor',
  summary: 'Check your setup and say how to fix what is wrong.',
  options: [APP],
  async run(ctx) {
    let problems = 0;
    const report = (ok: boolean, text: string, fix?: string): void => {
      line(ctx.stdout, `${ok ? 'ok  ' : 'FIX '} ${text}`);
      if (!ok) {
        problems += 1;
        if (fix !== undefined) line(ctx.stdout, `     ${fix}`);
      }
    };
    report(
      satisfies(process.versions.node, '>=22.0.0'),
      `Node ${process.versions.node}`,
      'Install Node 22 or newer.',
    );
    const agent = ctx.env.npm_config_user_agent?.split(' ')[0];
    if (agent !== undefined) report(true, `Package manager ${agent}`);

    const p = project(ctx);
    const { manifest, issues } = loadManifest(p.root, { dev: true });
    report(
      manifest !== undefined,
      'manifest.json',
      issues.map((i) => `${i.path}: ${i.message}`).join('\n     '),
    );
    try {
      const app = findApp(ctx, p);
      report(true, `App ${app.path}${app.version === undefined ? '' : ` (${app.version})`}`);
      if (manifest !== undefined) checkVersion(app, manifest.engines.kalends);
    } catch (e) {
      report(false, 'Kalends app', (e as Error).message);
    }
    const version = versionOf(p.root, 'kalends') ?? versionOf(p.root, '@kalends/sdk');
    report(
      version !== undefined,
      `kalends ${version ?? 'is not installed'}`,
      'npm install -D kalends',
    );
    if (manifest !== undefined) {
      report(
        satisfies(API_VERSION, manifest.engines.api),
        `Extension API ${API_VERSION} (manifest asks ${manifest.engines.api})`,
        'Set engines.api in manifest.json to match, or update the CLI.',
      );
    }
    const launchFile = join(p.root, '.vscode', 'launch.json');
    if (existsSync(launchFile)) {
      report(
        readFileSync(launchFile, 'utf8').includes(String(p.config.debugPort)),
        `VS Code launch.json uses port ${String(p.config.debugPort)}`,
        'Make "port" in .vscode/launch.json match debugPort in kalends.config.json.',
      );
    }
    report(
      await portFree(p.config.debugPort),
      `Port ${String(p.config.debugPort)} is free`,
      'Close the other development window, or use: kalends dev --port <number>',
    );
    line(ctx.stdout, problems === 0 ? 'Everything looks fine.' : `${String(problems)} to fix.`);
    return problems === 0 ? 0 : 1;
  },
};

const infoCommand: Command = {
  name: 'info',
  summary: 'Show the resolved settings, versions and paths.',
  options: [APP],
  run(ctx) {
    const p = project(ctx);
    let app: string;
    try {
      const found = findApp(ctx, p);
      app = `${found.path}${found.version === undefined ? '' : ` (${found.version})`}`;
    } catch {
      app = 'not found';
    }
    const rows: [string, string][] = [
      ['cli', VERSION],
      ['extension API', API_VERSION],
      ['sdk', versionOf(p.root, 'kalends') ?? versionOf(p.root, '@kalends/sdk') ?? 'not installed'],
      ['project', p.root],
      ['entry', p.entry],
      ['views', p.ui ?? 'none'],
      ['output', p.outDir],
      ['app', app],
      ['dev profile', p.config.devProfile],
      ['debug port', String(p.config.debugPort)],
      ['test data', p.config.seed],
    ];
    for (const [k, v] of rows) line(ctx.stdout, `${k.padEnd(14)} ${v}`);
    return Promise.resolve(0);
  },
};

const installCommand: Command = {
  name: 'install',
  summary: 'Open the app to install a .chx file, to try the packaged extension.',
  usage: 'install <file.chx>',
  options: [APP, PROFILE],
  async run(ctx) {
    const file = ctx.args.positional[0];
    if (file === undefined) throw new CliError('Say which file: kalends install <file.chx>');
    const path = resolve(ctx.cwd, file);
    if (!existsSync(path)) throw new CliError(`${path} does not exist.`);
    const profile = flag(ctx, 'profile') ?? 'dev';
    const app = locateApp({ flag: flag(ctx, 'app'), env: ctx.env, from: ctx.cwd });
    line(ctx.stdout, `Opening Kalends (profile "${profile}"). Approve the installation there.`);
    const child = (ctx.launch ?? launch)(app, [`--install=${path}`, `--profile=${profile}`]);
    return exited(child);
  },
};

const loginCommand: Command = {
  name: 'login',
  summary: 'Save the publishing token you made on the store website.',
  usage: 'login --token <token>',
  options: [
    { name: 'token', value: 'token', help: 'From the Publish page of the store.' },
    { name: 'server', value: 'url', help: `The Kalends server (default ${DEFAULT_SERVER}).` },
  ],
  run(ctx) {
    const token = flag(ctx, 'token');
    if (token === undefined) throw new CliError('Say which token: kalends login --token <token>');
    const server = login(ctx.env, token, flag(ctx, 'server'));
    line(ctx.stdout, `Saved. 'kalends publish' will upload to ${server}.`);
    return Promise.resolve(0);
  },
};

const publishCommand: Command = {
  name: 'publish',
  summary: 'Upload a package to the marketplace, where it waits for approval.',
  usage: 'publish [file.chx]',
  options: [],
  async run(ctx) {
    const given = ctx.args.positional[0];
    const path = given === undefined ? (await pack(project(ctx))).file : resolve(ctx.cwd, given);
    const sent = await publish(ctx.env, path);
    line(
      ctx.stdout,
      `Uploaded ${sent.id} ${sent.version}. It appears in the store once approved: ${sent.server}/dev`,
    );
    return 0;
  },
};

export const COMMANDS: readonly Command[] = [
  devCommand,
  buildCommand,
  validateCommand,
  packageCommand,
  testCommand,
  doctorCommand,
  infoCommand,
  installCommand,
  publishCommand,
  loginCommand,
];
