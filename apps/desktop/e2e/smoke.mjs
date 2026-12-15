/**
 * End-to-end smoke test and budget probe for the built app (prompt 04 §12, §14).
 *   pnpm build && node e2e/smoke.mjs [--idle]
 * Launches Electron with a throwaway profile, drives it over the DevTools protocol, checks the
 * main flows, and prints cold start, view-switch time and (with --idle) tray-idle memory.
 */
import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const port = 9400 + Math.floor(Math.random() * 400);
const profile = `e2e-${String(Date.now())}`;
const idle = process.argv.includes('--idle');

const t0 = Date.now();
const child = spawn(
  electronPath,
  [
    root,
    `--profile=${profile}`,
    // A covered window stops painting, which would stall the frame-timing checks.
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    `--remote-debugging-port=${String(port)}`,
    `--extensionDevelopmentPath=${join(root, 'test', 'view-extension')}`,
  ],
  {
    stdio: 'ignore',
  },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra === '' ? '' : `  (${extra})`}\n`);
};

async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://localhost:${String(port)}/json/list`)).json();
      const page = list.find((p) => p.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  throw new Error('Electron did not expose a page');
}

const wsUrl = await connect();
const ws = new WebSocket(wsUrl);
let nextId = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  pending.get(d.id)?.(d);
};
await new Promise((r) => (ws.onopen = r));
const evaluate = async (expression) => {
  const id = ++nextId;
  const reply = new Promise((r) => pending.set(id, r));
  ws.send(
    JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    }),
  );
  const d = await reply;
  if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.text);
  return d.result?.result?.value;
};

/** Opens the probe's view and reads what its frame (a process of its own) could and could not do. */
async function checkView() {
  const opened = await evaluate(`(() => {
    const tab = document.querySelector('[aria-label="Probe view"]');
    tab?.click();
    return !!tab;
  })()`);
  check('view: activity entry', opened === true);
  let target;
  for (let i = 0; i < 50 && target === undefined; i++) {
    const list = await (await fetch(`http://localhost:${String(port)}/json/list`)).json();
    target = list.find((p) => p.url.startsWith('kalends-ext://attack.view/ui/'));
    if (target === undefined) await sleep(100);
  }
  check('view: frame has its own target', target !== undefined);
  if (target === undefined) return;
  const frame = new WebSocket(target.webSocketDebuggerUrl);
  const replies = new Map();
  let seq = 0;
  frame.onmessage = (m) => {
    const d = JSON.parse(m.data);
    replies.get(d.id)?.(d.result?.result?.value);
  };
  await new Promise((r) => (frame.onopen = r));
  const inFrame = (expression) => {
    const id = ++seq;
    const reply = new Promise((r) => replies.set(id, r));
    const params = { expression, returnByValue: true };
    frame.send(JSON.stringify({ id, method: 'Runtime.evaluate', params }));
    return reply;
  };
  let text = 'running';
  for (let i = 0; i < 80 && !String(text).startsWith('{'); i++) {
    await sleep(100);
    text = await inFrame(`document.getElementById('out')?.textContent`);
  }
  const got = String(text).startsWith('{') ? JSON.parse(text) : {};
  const want = {
    node: 'blocked',
    appApi: 'blocked',
    parent: 'blocked',
    top: 'blocked',
    popup: 'blocked',
    storage: 'blocked',
    webrtc: 'blocked',
    fetch: 'blocked',
    query: 'ok',
    write: 'METHOD_NOT_FOUND',
    secrets: 'METHOD_NOT_FOUND',
    network: 'METHOD_NOT_FOUND',
    worker: 'ok',
    theme: 'ok',
    init: 'ok',
  };
  for (const [k, v] of Object.entries(want)) check(`view: ${k}`, got[k] === v, String(got[k]));
  await inFrame(`location.href = 'other.html'`);
  await sleep(700);
  const moved = await inFrame(`document.getElementById('moved') !== null`);
  check('view: cannot navigate itself', moved !== true);
  frame.close();
  const hello = await evaluate(`(async () => {
    [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Probe ready'))?.click();
    await new Promise((r) => setTimeout(r, 1500));
    return document.body.innerText.includes('Hello from the probe');
  })()`);
  check('status item runs its command', hello === true);
}

const BUTTON = (label) =>
  `[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === ${JSON.stringify(label)})`;

try {
  // Cold start → interactive: the toolbar and the first window of data are on screen.
  let ready = false;
  while (!ready && Date.now() - t0 < 20_000) {
    ready = await evaluate(`!!(${BUTTON('Today')}) && document.readyState === 'complete'`).catch(
      () => false,
    );
    if (!ready) await sleep(50);
  }
  const cold = Date.now() - t0;
  check('cold start to interactive < 2000 ms', ready && cold < 2000, `${String(cold)} ms`);

  // Flows through the real IPC bridge.
  const flows = await evaluate(`(async () => {
    const c = window.kalends;
    const out = {};
    const dir = await c.directories.create({ parentId: null, name: 'E2E' });
    out.dir = dir.ok;
    const now = Date.now();
    const iso = (m) => new Date(now + m * 60000).toISOString().slice(0, 19) + 'Z';
    const item = await c.items.create({ draft: { directoryId: dir.value.id, title: 'Smoke zebra item', semanticType: 'event',
      temporal: { shape: 'interval', start: iso(60), startZone: 'UTC', end: iso(90), endZone: 'UTC' } } });
    out.create = item.ok;
    const found = await c.search.query({ text: 'zebra', limit: 10, zone: 'UTC' });
    out.search = found.ok && found.value.length === 1;
    const del = await c.items.delete({ ids: [item.value.id] });
    out.trash = del.ok && (await c.trash.list({})).value.items.some((i) => i.id === item.value.id);
    const back = await c.items.restore({ ids: [item.value.id] });
    out.restore = back.ok;
    const u = await c.ops.undo({});
    out.undo = u.ok;
    const exp = await c.exchange.export({ format: 'json', directoryIds: null });
    out.export = exp.ok && exp.value.content.includes('E2E');
    const forbidden = await c.shell.openExternal({ url: 'file:///etc/passwd' });
    out.blocksFileUrl = !forbidden.ok;
    return out;
  })()`);
  for (const [k, v] of Object.entries(flows)) check(`flow: ${k}`, v === true);

  // Extensions: the page renders, the list call works, and the internal data channel is absent.
  const ext = await evaluate(`(async () => {
    const list = await window.kalends.extensions.list({});
    const tab = document.querySelector('[aria-label="Extensions"]');
    tab?.click();
    await new Promise((r) => setTimeout(r, 500));
    return {
      list: list.ok && Array.isArray(list.value),
      page: document.body.innerText.includes('View probe'),
      statusItem: document.body.innerText.includes('Probe ready'),
      internalHidden: window.kalends.xhost === undefined,
    };
  })()`);
  for (const [k, v] of Object.entries(ext)) check(`extensions: ${k}`, v === true);
  await checkView();
  await evaluate(`document.querySelector('[aria-label="Calendar"]')?.click()`);
  await sleep(500);

  // View switch: click → two animation frames (committed render).
  const switchMs = await evaluate(`(async () => {
    const times = [];
    for (const label of ['Month', 'Day', 'Week', 'Month', 'Schedule', 'Week']) {
      const b = ${BUTTON('__x__')} ?? [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === label);
      if (!b) continue;
      const t = performance.now();
      b.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      times.push(performance.now() - t);
    }
    return times;
  })()`);
  const worst = Math.max(...switchMs);
  check(
    'view switch < 100 ms',
    switchMs.length >= 4 && worst < 100,
    `${switchMs.map((x) => x.toFixed(0)).join('/')} ms`,
  );

  // Security: the renderer has no Node.
  check(
    'renderer is sandboxed',
    (await evaluate('typeof require === "undefined" && typeof process === "undefined"')) === true,
  );

  if (idle) {
    await evaluate('window.close()').catch(() => undefined); // hides to the tray
    process.stdout.write('hidden; waiting 130 s for the renderer to be released…\n');
    await sleep(130_000);
    const mb = Number(
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          '[math]::Round(((Get-Process electron -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum) / 1MB)',
        ],
        { encoding: 'utf8' },
      ).trim(),
    );
    check('tray idle <= 150 MB total', mb <= 150, `${String(mb)} MB working set, all processes`);
  }
} catch (e) {
  failed++;
  process.stdout.write(`FAIL  ${e instanceof Error ? e.message : String(e)}\n`);
} finally {
  ws.close();
  child.kill();
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  await sleep(500);
  try {
    rmSync(join(process.env.APPDATA ?? '', 'desktop', 'profiles', profile), {
      recursive: true,
      force: true,
    });
  } catch {
    /* profile location differs per platform; harmless */
  }
}
process.exit(failed === 0 ? 0 : 1);
