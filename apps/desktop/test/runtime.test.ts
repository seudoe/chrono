/**
 * `@security` end-to-end: a probe extension in the real host, through the real router and data
 * service. Runs the built bundle: `pnpm run build:main` first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  existsSync(runner) && electronBin !== undefined && process.env.KALENDS_SKIP_ATTACK !== '1';

interface Run {
  readonly fatal?: string;
  readonly ran: boolean;
  readonly spinEnded: boolean;
  readonly bloatEnded: boolean;
  readonly aliveAfter: boolean;
  readonly coldActivationMs: number;
  readonly result: Record<string, string | number>;
  readonly memoryMb: number[];
  readonly runtimeAfterDisable: string;
  readonly afterDisable: string;
  readonly secretLeaked: boolean;
}

describe.skipIf(!canRun)('@security runtime end to end', () => {
  let run: Run;
  beforeAll(() => {
    const work = mkdtempSync(join(tmpdir(), 'kalends-runtime-'));
    const out = join(work, 'out.json');
    const { ELECTRON_RUN_AS_NODE: _unused, ...inherited } = process.env;
    const r = spawnSync(electronBin ?? '', [runner], {
      env: {
        ...inherited,
        RUNTIME_WORK: work,
        RUNTIME_OUT: out,
        RUNTIME_FIXTURE: join(app, 'test', 'runtime-extension'),
      },
      timeout: 160_000,
      encoding: 'utf8',
    });
    expect(existsSync(out), r.stderr).toBe(true);
    run = JSON.parse(readFileSync(out, 'utf8')) as Run;
    expect(run.fatal).toBeUndefined();
    const { audit: _audit, ...summary } = run as Run & { audit?: unknown };
    process.stdout.write(`[runtime] ${JSON.stringify(summary)}\n`);
  }, 180_000);

  it('runs a command and lets approved calls through', () => {
    expect(run.ran).toBe(true);
    expect(run.result).toMatchObject({
      create: 'ok',
      secretSet: 'ok',
      secretRoundTrip: 'ok',
      upsert2000: 'ok',
    });
  });

  it('refuses everything that was not approved or does not exist', () => {
    expect(run.result).toMatchObject({
      deleteNotApproved: 'CAPABILITY_MISSING',
      moveNotApproved: 'CAPABILITY_MISSING',
      notifyNotApproved: 'CAPABILITY_MISSING',
      originNotApproved: 'NETWORK_ORIGIN_DENIED',
      privateAddress: 'NETWORK_ORIGIN_DENIED',
      unknownMethod: 'METHOD_NOT_FOUND',
      internalMethod: 'METHOD_NOT_FOUND',
      extraParam: 'VALIDATION_FAILED',
    });
  });

  it('limits a flood without dying', () => {
    expect(Number(run.result.floodRefused)).toBeGreaterThan(200);
  });

  it('ends an endless loop and a memory hog, and keeps serving', () => {
    expect(run).toMatchObject({ spinEnded: true, bloatEnded: true, aliveAfter: true });
  });

  it('stops at once when disabled, and never stores a secret in clear text', () => {
    expect(run.afterDisable).toBe('EXTENSION_DISABLED');
    expect(run.runtimeAfterDisable).toBe('stopped');
    expect(run.secretLeaked).toBe(false);
  });
});
