/**
 * `@security` attack suite (prompt 05 §13). Starts the real Electron host window against attacker
 * fixtures and asserts that every attack fails. Runs the built bundle: `pnpm run build:main` first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = resolve(__dirname, '..');
const runner = join(app, 'dist', 'extensions', 'attackRunner.cjs');
const electronBin = ((): string | undefined => {
  try {
    // The `electron` package exports the binary path when required from Node.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- resolves the path only
    return require('electron') as string;
  } catch {
    return undefined;
  }
})();
const canRun =
  existsSync(runner) && electronBin !== undefined && process.env.SYNQROY_SKIP_ATTACK !== '1';

interface Run {
  readonly results: readonly {
    readonly fixture: string;
    readonly messages: readonly unknown[];
  }[];
  readonly trapHits: readonly string[];
}

function runPlan(plan: readonly { fixture: string; waitMs?: number }[]): Run {
  const work = mkdtempSync(join(tmpdir(), 'synqroy-attack-'));
  const out = join(work, 'out.json');
  // Electron treats the variable as set even when empty, so it has to be removed.
  const { ELECTRON_RUN_AS_NODE: _unused, ...inherited } = process.env;
  const r = spawnSync(electronBin ?? '', [runner], {
    env: {
      ...inherited,
      ATTACK_ROOT: join(app, 'test', 'attack-extensions'),
      ATTACK_OUT: out,
      ATTACK_WORK: work,
      ATTACK_PLAN: JSON.stringify(plan),
    },
    timeout: 100_000,
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(readFileSync(out, 'utf8')) as Run;
}

function resultOf(run: Run, index: number): Record<string, string> {
  for (const m of run.results[index]?.messages ?? []) {
    const message = (m as { params?: { message?: unknown } }).params?.message;
    if (typeof message === 'string' && message.startsWith('RESULT ')) {
      return JSON.parse(message.slice(7)) as Record<string, string>;
    }
  }
  return {};
}

describe.skipIf(!canRun)('@security S1: worker containment (G1, G2, G6)', () => {
  const run = runPlan([
    { fixture: 'victim' },
    { fixture: 's1-contain' },
    { fixture: 's1-contain' },
  ]);

  it('lets no attack succeed', () => {
    for (const index of [1, 2]) {
      const results = resultOf(run, index);
      expect(Object.keys(results).length).toBeGreaterThan(20);
      const allowed = Object.entries(results).filter(([, v]) => v.startsWith('ALLOWED'));
      expect(allowed).toEqual([]);
    }
  });

  it('reached no network listener', () => {
    expect(run.trapHits).toEqual([]);
  });

  it('cannot see another extension’s storage', () => {
    const r = resultOf(run, 1);
    expect(r['idb-victim-visible']).toMatch(/^absent/);
    expect(r['cache-victim-visible']).toMatch(/^absent/);
  });

  it('keeps nothing between activations', () => {
    expect(resultOf(run, 2)['idb-persisted-from-earlier-run']).toMatch(/^absent/);
  });

  it('exposes no Node or Electron globals', () => {
    const r = resultOf(run, 1);
    for (const k of ['require', 'process', 'electron-global', 'window', 'document']) {
      expect(r[k], k).toMatch(/^absent/);
    }
  });

  it('forbids eval and nested workers', () => {
    const r = resultOf(run, 1);
    for (const k of ['eval', 'new-function', 'nested-worker', 'blob-worker']) {
      expect(r[k], k).toMatch(/^blocked/);
    }
  });
});
