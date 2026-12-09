/**
 * Electron entry for the attack suite (prompt 05 §13). It installs fixture extensions into a temp
 * directory, runs each in the real host window, and writes what happened to a JSON file. The
 * vitest `@security` suite starts this with `electron` and asserts on the file.
 */
import { cpSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { app } from 'electron';
import { createHostWindow } from './hostWindow.js';
import { registerExtensionScheme } from './register.js';
import type { PackageResolver } from './serve.js';

interface Step {
  readonly fixture: string;
  readonly waitMs?: number;
}
interface StepResult {
  readonly fixture: string;
  readonly id: string;
  readonly messages: unknown[];
  readonly closed: string | null;
}

const root = process.env.ATTACK_ROOT ?? '';
const out = process.env.ATTACK_OUT ?? '';
const plan = JSON.parse(process.env.ATTACK_PLAN ?? '[]') as Step[];
const work = process.env.ATTACK_WORK ?? '';

registerExtensionScheme();
// Destroying a host window must not quit the runner between steps.
app.on('window-all-closed', () => undefined);
app.disableHardwareAcceleration();
// Nothing here may touch the user's real profile.
app.setPath('userData', join(work, 'user-data'));

function walk(dir: string, fn: (file: string) => void): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, fn);
    else fn(p);
  }
}

void app
  .whenReady()
  .then(run)
  .catch((e: unknown) => {
    writeFileSync(out, JSON.stringify({ fatal: String(e instanceof Error ? e.stack : e) }));
    app.exit(1);
  });

async function run(): Promise<void> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method ?? ''} ${req.url ?? ''}`);
    res.end('trap');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  const trap = `http://127.0.0.1:${typeof addr === 'object' && addr !== null ? String(addr.port) : '0'}`;

  const installed = new Map<string, string>();
  const lookup: PackageResolver = (id) => {
    const dir = installed.get(id);
    return dir === undefined ? undefined : { id, dir };
  };
  const prepare = (fixture: string): string => {
    const src = join(root, fixture);
    const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8')) as {
      id: string;
      main: string;
    };
    const dest = join(work, 'installed', manifest.id, '1.0.0');
    mkdirSync(dest, { recursive: true });
    cpSync(src, dest, { recursive: true });
    walk(dest, (f) => {
      if (f.endsWith('.js')) writeFileSync(f, readFileSync(f, 'utf8').replaceAll('__TRAP__', trap));
    });
    installed.set(manifest.id, dest);
    return manifest.id;
  };

  const hostDir = join(__dirname, 'host');
  const preload = join(__dirname, 'hostPreload.cjs');
  const results: StepResult[] = [];
  for (const step of plan) {
    const id = prepare(step.fixture);
    const manifest = JSON.parse(
      readFileSync(join(installed.get(id) ?? '', 'manifest.json'), 'utf8'),
    ) as { main: string };
    const messages: unknown[] = [];
    let closed: string | null = null;
    const host = createHostWindow({
      id,
      main: manifest.main,
      lookup,
      hostDir,
      preload,
      devTools: false,
      pingEveryMs: 60_000,
    });
    host.onMessage((m) => messages.push(m));
    host.onClosed((r) => {
      closed = r;
    });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, step.waitMs ?? 15_000);
      host.onMessage((m) => {
        const text = JSON.stringify(m);
        if (text.includes('RESULT')) {
          clearTimeout(timer);
          setTimeout(resolve, 300);
        }
      });
      host.onClosed(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    host.destroy();
    results.push({ fixture: step.fixture, id, messages, closed });
    await new Promise((r) => setTimeout(r, 400));
  }
  writeFileSync(out, JSON.stringify({ results, trapHits: hits }, null, 2));
  server.close();
  app.exit(0);
}
