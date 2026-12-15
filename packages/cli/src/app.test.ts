import { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkVersion, locateApp, standardPaths, type Launch } from './app.js';
import { main } from './main.js';
import { removeProjects, testProject } from './testProject.js';

afterAll(removeProjects);

interface Ran {
  code: number;
  out: string;
  err: string;
  launched: string[][];
}

async function run(cwd: string, argv: string[], stop?: AbortController): Promise<Ran> {
  const ran: Ran = { code: -1, out: '', err: '', launched: [] };
  const launch: Launch = (_app, args) => {
    ran.launched.push([...args]);
    const child = Object.assign(new EventEmitter(), { kill: () => true });
    setImmediate(() => child.emit('exit', 0));
    return child as unknown as ReturnType<Launch>;
  };
  ran.code = await main(argv, {
    cwd,
    env: {},
    launch,
    ...(stop === undefined ? {} : { signal: stop.signal }),
    stdout: {
      write: (t) => {
        ran.out += t;
        if (t.includes('build finished')) stop?.abort();
      },
    },
    stderr: { write: (t) => (ran.err += t) },
  });
  return ran;
}

/** A project with a stand-in for the installed app. */
const withApp = (): { root: string; app: string } => {
  const root = testProject({ 'fake/Kalends.exe': '', 'test/fixtures/profile.json': '{}' });
  return { root, app: join(root, 'fake', 'Kalends.exe') };
};

describe('finding the app', () => {
  it('prefers the flag, then the variable, then the config', () => {
    const { root, app } = withApp();
    const base = { env: {}, from: root, home: root };
    expect(locateApp({ ...base, flag: app }).path).toBe(app);
    expect(locateApp({ ...base, env: { KALENDS_APP_PATH: app } }).kind).toBe('installed');
    expect(locateApp({ ...base, configured: 'fake/Kalends.exe' }).path).toBe(app);
    expect(() => locateApp({ ...base, flag: 'nowhere' })).toThrow('no Kalends app');
  });

  it('says what to do when there is none', () => {
    const root = testProject();
    expect(() =>
      locateApp({
        env: { LOCALAPPDATA: root, ProgramFiles: root },
        from: root,
        home: root,
        platform: 'win32',
      }),
    ).toThrow('--app');
    expect(standardPaths('darwin', {}, '/h')[0]).toContain('Kalends.app');
    expect(standardPaths('linux', {}, '/h')[0]).toContain('.local');
  });

  it('checks the version when it knows it', () => {
    const app = {
      command: 'x',
      baseArgs: [],
      path: 'x',
      version: '0.5.0',
      kind: 'repository' as const,
    };
    expect(() => {
      checkVersion(app, '^1.0.0');
    }).toThrow('engines.kalends');
    expect(() => {
      checkVersion(app, '>=0.0.0');
    }).not.toThrow();
  });
});

describe('commands that use the app', () => {
  it('dev builds, then starts a separate profile with test data and a debug port', async () => {
    const { root, app } = withApp();
    const ran = await run(root, ['dev', '--app', app, '--clean-profile']);
    expect(ran.err).toBe('');
    expect(ran.out).toContain('[kalends] build started');
    expect(ran.out).toContain('[kalends] build finished with 0 errors');
    expect(ran.launched[0]).toEqual([
      `--extensionDevelopmentPath=${root}`,
      '--profile=dev',
      '--remote-debugging-port=9333',
      `--seed=${join(root, 'test', 'fixtures', 'profile.json')}`,
      '--clean-profile',
    ]);
    expect(readFileSync(join(root, 'dist', '.build-id'), 'utf8')).toMatch(/\d+-1/);
  });

  it('dev --no-launch only watches, until stopped', async () => {
    const { root } = withApp();
    const ran = await run(root, ['dev', '--no-launch'], new AbortController());
    expect(ran.code).toBe(0);
    expect(ran.launched).toEqual([]);
  });

  it('install hands the file to the app', async () => {
    const { root, app } = withApp();
    writeFileSync(join(root, 'x.chx'), 'x');
    const ran = await run(root, ['install', 'x.chx', '--app', app]);
    expect(ran.launched[0]).toEqual([`--install=${join(root, 'x.chx')}`, '--profile=dev']);
    expect((await run(root, ['install'])).err).toContain('which file');
    expect((await run(root, ['install', 'no.chx'])).err).toContain('does not exist');
  });

  it('info and doctor describe the setup', async () => {
    const { root, app } = withApp();
    const info = await run(root, ['info', '--app', app]);
    expect(info.out).toContain(app);
    const server = createServer();
    await new Promise<void>((done) => server.listen(9333, '127.0.0.1', done));
    const doctor = await run(root, ['doctor', '--app', app]);
    server.close();
    expect(doctor.out).toContain('FIX  Port 9333 is free');
    expect(doctor.out).toContain('FIX  @kalends/test is not installed');
    expect(doctor.code).toBe(1);
  });

  it('test says what is missing', async () => {
    const { root } = withApp();
    expect((await run(root, ['test', '--unit'])).err).toContain('no test/unit');
    expect((await run(root, ['test'])).err).toContain('No tests');
  });
});
