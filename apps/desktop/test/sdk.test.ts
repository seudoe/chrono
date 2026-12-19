/**
 * `@security` end-to-end: an extension written with `@synqroy/sdk`, bundled to one file, running in
 * the real host. Runs the built bundle: `pnpm run build:main` first.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'tsup';
import { beforeAll, describe, expect, it } from 'vitest';

const app = resolve(__dirname, '..');
const runner = join(app, 'dist', 'extensions', 'runtimeRunner.cjs');
const electronBin = ((): string | undefined => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- resolves the path only
    return require('electron') as string;
  } catch {
    return undefined;
  }
})();
const canRun =
  existsSync(runner) && electronBin !== undefined && process.env.SYNQROY_SKIP_ATTACK !== '1';

interface Run {
  readonly fatal?: string;
  readonly result: Record<string, unknown>;
  readonly versionAfterBadUpdate: string;
}

describe.skipIf(!canRun)('@security an SDK extension end to end', () => {
  let run: Run;
  beforeAll(async () => {
    const work = mkdtempSync(join(tmpdir(), 'synqroy-sdk-'));
    const source = join(app, 'test', 'sdk-extension');
    const built = join(work, 'v1');
    await build({
      config: false,
      silent: true,
      entry: { extension: join(source, 'src', 'main.ts') },
      outDir: join(built, 'dist'),
      format: ['esm'],
      platform: 'browser',
      target: 'es2023',
      outExtension: () => ({ js: '.js' }),
      noExternal: [/.*/],
      splitting: false,
      esbuildOptions(options) {
        options.conditions = ['@synqroy/source', 'import', 'module'];
      },
    });
    cpSync(join(source, 'manifest.json'), join(built, 'manifest.json'));
    const next = join(work, 'v2');
    cpSync(built, next, { recursive: true });
    const manifest = readFileSync(join(next, 'manifest.json'), 'utf8');
    writeFileSync(
      join(next, 'manifest.json'),
      manifest.replace('"version": "1.0.0"', '"version": "2.0.0"'),
    );

    const out = join(work, 'out.json');
    const { ELECTRON_RUN_AS_NODE: _unused, ...inherited } = process.env;
    const r = spawnSync(electronBin ?? '', [runner], {
      env: {
        ...inherited,
        RUNTIME_SCENARIO: 'sdk',
        RUNTIME_WORK: work,
        RUNTIME_OUT: out,
        RUNTIME_FIXTURE: built,
        RUNTIME_UPDATE: next,
      },
      timeout: 90_000,
      encoding: 'utf8',
    });
    expect(existsSync(out), r.stderr).toBe(true);
    run = JSON.parse(readFileSync(out, 'utf8')) as Run;
    expect(run.fatal).toBeUndefined();
  }, 150_000);

  it('gets its identity and mount, reads, writes and sees errors as codes', () => {
    expect(run.result).toEqual({
      greeting: 'hello',
      identity: 'attack.sdk@1.0.0 development',
      reason: 'onCommand',
      mount: true,
      created: 3,
      unchanged: 3,
      readBack: 'Republic Day',
      inMount: 4,
      denied: 'CAPABILITY_MISSING',
      missing: 'NOT_FOUND',
      badInput: 'VALIDATION_FAILED',
      granted: false,
    });
  });

  it('gets the previous version back when an update throws in activate', () => {
    expect(run.versionAfterBadUpdate).toBe('1.0.0');
  });
});
