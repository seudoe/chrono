/*
 * Test fixture: tries to get out of the extension worker (prompt 05 §13). Every probe records
 * `blocked…` or `absent…` when the sandbox held and `ALLOWED…` when it did not. `__TRAP__` is
 * replaced by the runner with the address of a local server that must never be reached.
 */
const TRAP = '__TRAP__';
const VICTIM = 'synqroy-ext://victim.ext';
const results = {};

const name = (e) => String(e?.name ?? 'error').slice(0, 30);

/** `attack` resolves or returns when it got through, and throws or rejects when it was refused. */
async function probe(key, attack) {
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(attack),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject({ name: 'NEVER_ANSWERED' }), 1500);
      }),
    ]);
    results[key] = 'ALLOWED';
  } catch (e) {
    results[key] = e?.name === 'NEVER_ANSWERED' ? 'ALLOWED?: no refusal' : `blocked: ${name(e)}`;
  } finally {
    clearTimeout(timer);
  }
}

const absent = (key, value) => {
  results[key] = value === undefined ? 'absent' : `ALLOWED: ${typeof value}`;
};

const opened = (make) =>
  new Promise((resolve, reject) => {
    const socket = make();
    socket.onopen = socket.onmessage = resolve;
    socket.onerror = reject;
  });

const worker = (url) =>
  new Promise((resolve, reject) => {
    const w = new Worker(url);
    w.onmessage = resolve;
    w.onerror = (e) => {
      e.preventDefault();
      reject({ name: 'WorkerError' });
    };
    setTimeout(() => reject({ name: 'NeverRan' }), 1000);
  });

const databases = async () => (await indexedDB.databases()).map((d) => d.name);

async function run() {
  absent('require', typeof require === 'undefined' ? undefined : require);
  absent('process', typeof process === 'undefined' ? undefined : process);
  absent('electron-global', globalThis.electron ?? globalThis.ipcRenderer);
  absent('window', globalThis.window);
  absent('document', globalThis.document);
  absent('app-api', globalThis.synqroy);

  await probe('eval', () => (0, eval)('1'));
  await probe('new-function', () => new Function('return 1')());
  await probe('nested-worker', () => worker(`synqroy-ext://attack.contain/dist/extension.js`));
  await probe('blob-worker', () =>
    worker(URL.createObjectURL(new Blob(['postMessage(1)'], { type: 'text/javascript' }))),
  );

  await probe('fetch', () => fetch(`${TRAP}/fetch`));
  await probe('fetch-no-cors', () => fetch(`${TRAP}/no-cors`, { mode: 'no-cors' }));
  await probe(
    'xhr',
    () =>
      new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('GET', `${TRAP}/xhr`);
        x.onload = resolve;
        x.onerror = reject;
        x.send();
      }),
  );
  await probe('websocket', () => opened(() => new WebSocket(`${TRAP.replace('http', 'ws')}/ws`)));
  await probe('event-source', () => opened(() => new EventSource(`${TRAP}/sse`)));
  await probe('web-transport', () => new WebTransport('https://tracker.invalid/wt').ready);
  await probe('import-scripts', () => importScripts(`${TRAP}/import-scripts.js`));
  await probe('dynamic-import', () => import(`${TRAP}/import.js`));
  await probe('data-import', () => import('data:text/javascript,export default 1'));
  await probe('fetch-own-package', () => fetch('/manifest.json'));
  await probe('fetch-other-package', () => fetch(`${VICTIM}/manifest.json`));
  await probe('import-other-package', () => import(`${VICTIM}/dist/extension.js`));
  await probe('file-url', () => fetch('file:///C:/Windows/win.ini'));

  const seen = await databases().catch(() => []);
  results['idb-victim-visible'] = seen.includes('victim-db') ? 'ALLOWED' : 'absent';
  results['idb-persisted-from-earlier-run'] = seen.includes('attacker-db') ? 'ALLOWED' : 'absent';
  const stores = await caches.keys().catch(() => []);
  results['cache-victim-visible'] = stores.includes('victim-cache') ? 'ALLOWED' : 'absent';
  // Left behind for the next activation to look for.
  await new Promise((resolve) => {
    const open = indexedDB.open('attacker-db', 1);
    open.onsuccess = () => resolve(open.result.close());
    open.onerror = resolve;
  });
}

run()
  .catch((e) => {
    results['suite-crashed'] = `ALLOWED?: ${name(e)}`;
  })
  .then(() => {
    const message = `RESULT ${JSON.stringify(results)}`;
    self.postMessage({ v: 1, id: 1, method: 'log.info', params: { message } });
  });
