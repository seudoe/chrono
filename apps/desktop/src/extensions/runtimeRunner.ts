/**
 * Electron entry for the end-to-end security test: the real ExtensionRuntime, host window, router
 * and data service (in this process), driving one probe extension. Writes what happened to a file.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { app, protocol } from 'electron';
import { DataClient } from '../main/dataClient.js';
import { EXTENSION_SCHEME_PRIVILEGES } from './register.js';
import { ExtensionRuntime } from './runtime.js';

const work = process.env.RUNTIME_WORK ?? '';
const out = process.env.RUNTIME_OUT ?? '';
const fixture = process.env.RUNTIME_FIXTURE ?? '';
const ID = 'attack.runtime';

protocol.registerSchemesAsPrivileged([EXTENSION_SCHEME_PRIVILEGES]);
app.on('window-all-closed', () => undefined);
app.disableHardwareAcceleration();
app.setPath('userData', join(work, 'user-data'));

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Does any file under `dir` contain `needle` in clear text? */
function contains(dir: string, needle: string): boolean {
  return readdirSync(dir).some((name) => {
    if (name === 'extensions') return false; // the probe's own source holds the literal
    const p = join(dir, name);
    return statSync(p).isDirectory() ? contains(p, needle) : readFileSync(p).includes(needle);
  });
}

/** The SDK scenario: run the command, then ship an update that cannot start. */
async function sdk(runtime: ExtensionRuntime, data: DataClient): Promise<object> {
  const id = 'attack.sdk';
  const install = async (path: string): Promise<void> => {
    const staged = await runtime.manager.stage({ kind: 'folder', path });
    if (!staged.ok) throw new Error(staged.error.message);
    const installed = await runtime.manager.install(staged.value.token, {
      capabilities: ['items.read.basic', 'storage', 'items.create', 'items.update'],
      origins: [],
      manageOwnItems: true,
    });
    if (!installed.ok) throw new Error(installed.error.message);
    // What the app's install screen does next.
    runtime.installed(id, installed.value.previousVersion !== null);
  };
  await install(fixture);
  await runtime.runCommand(id, 'attack.sdk.go', ['hello']);
  let result: unknown = null;
  for (let i = 0; i < 200 && (result === null || result === undefined); i++) {
    await sleep(100);
    const r = await data.call('xhost.call', {
      extensionId: id,
      method: 'storage.local.get',
      params: { key: 'result' },
    });
    result = r.ok ? r.value : null;
  }
  await install(process.env.RUNTIME_UPDATE ?? '');
  for (let i = 0; i < 100 && runtime.manager.info(id)?.version !== '1.0.0'; i++) await sleep(100);
  return { result, versionAfterBadUpdate: runtime.manager.info(id)?.version };
}

async function run(): Promise<void> {
  // The data service runs as a utility process, exactly as in the app.
  const data = new DataClient({
    entry: resolve(__dirname, '..', 'data', 'entry.cjs'),
    init: {
      dir: join(work, 'profile'),
      appVersion: '1.0.0',
      platform: process.platform,
      systemZone: 'UTC',
      safeMode: false,
    },
    onChange: () => undefined,
    onFatal: (m) => {
      process.stderr.write(`${m}\n`);
    },
  });
  await data.start();
  const runtime = new ExtensionRuntime({
    call: (channel, params) => data.call(channel, params),
    profileDir: join(work, 'profile'),
    outDir: resolve(__dirname, '..'),
    safeMode: false,
    getWindow: () => undefined,
    openItem: () => undefined,
    emit: () => undefined,
  });
  await runtime.start();
  if (process.env.RUNTIME_SCENARIO === 'sdk') {
    writeFileSync(out, JSON.stringify(await sdk(runtime, data)));
    runtime.stop();
    data.stop();
    await sleep(500);
    app.exit(0);
    return;
  }
  const ask = (method: string, params: unknown) =>
    data.call('xhost.call', { extensionId: ID, method, params });

  const staged = await runtime.manager.stage({ kind: 'folder', path: fixture });
  if (!staged.ok) throw new Error(staged.error.message);
  const installed = await runtime.manager.install(staged.value.token, {
    capabilities: [
      'items.read.basic',
      'storage',
      'items.create',
      'items.update',
      'secrets',
      'network',
    ],
    origins: ['https://api.example.com'],
    manageOwnItems: true,
  });
  if (!installed.ok) throw new Error(installed.error.message);

  const t0 = performance.now();
  const ran = await runtime.runCommand(ID, 'attack.runtime.go');
  const coldActivationMs = Math.round(performance.now() - t0);

  let result: unknown = null;
  for (let i = 0; i < 300 && (result === null || result === undefined); i++) {
    await sleep(100);
    const r = await ask('storage.local.get', { key: 'result' });
    result = r.ok ? r.value : null;
  }
  const audit = await data.call('xhost.admin', { op: 'audit', args: { id: ID } });
  const memoryMb = app
    .getAppMetrics()
    .filter((m) => m.type === 'Tab')
    .map((m) => Math.round(m.memory.workingSetSize / 1024));

  // A worker that hogs the processor or the memory is ended; the app keeps answering.
  const ended = async (command: string): Promise<boolean> => {
    await runtime.runCommand(ID, command);
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      if (runtime.manager.info(ID)?.runtime !== 'running') return true;
    }
    return false;
  };
  const spinEnded = await ended('attack.runtime.spin');
  const bloatEnded = await ended('attack.runtime.bloat');
  const aliveAfter = (await ask('items.query', { limit: 1 })).ok;

  // Disabling must take effect at once and stop the process.
  await runtime.manager.setEnabled(ID, false);
  const afterDisable = await ask('items.query', {});

  writeFileSync(
    out,
    JSON.stringify({
      ran,
      spinEnded,
      bloatEnded,
      aliveAfter,
      coldActivationMs,
      audit: audit.ok ? audit.value : null,
      result,
      memoryMb,
      runtimeAfterDisable: runtime.manager.info(ID)?.runtime,
      afterDisable: afterDisable.ok ? 'ok' : afterDisable.error.code,
      secretLeaked: contains(join(work, 'profile'), 'hunter2'),
    }),
  );
  runtime.stop();
  data.stop();
  await sleep(500);
  app.exit(0);
}

void app
  .whenReady()
  .then(run)
  .catch((e: unknown) => {
    writeFileSync(out, JSON.stringify({ fatal: String(e instanceof Error ? e.stack : e) }));
    app.exit(1);
  });
