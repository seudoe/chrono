/*
 * Test fixture: drives the real host, router and data service over the raw protocol (no SDK), and
 * stores what each call answered. `spin` and `bloat` misbehave so the host has to end the worker.
 */
const pending = new Map();
let next = 0;
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++next;
    pending.set(id, resolve);
    self.postMessage({ v: 1, id, method, params });
  });
const code = async (method, params) => {
  const reply = await call(method, params);
  return reply.error ? reply.error.code : 'ok';
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const event = (i) => {
  const start = new Date(Date.UTC(2027, 0, 1) + i * 3_600_000).toISOString().slice(0, 19) + 'Z';
  const end = new Date(Date.UTC(2027, 0, 1) + i * 3_600_000 + 1_800_000).toISOString().slice(0, 19);
  return {
    title: `Probe ${i}`,
    temporal: { shape: 'interval', start, startZone: 'UTC', end: `${end}Z`, endZone: 'UTC' },
  };
};

async function probe() {
  const out = {};
  out.create = await code('items.create', event(0));
  out.secretSet = await code('secrets.set', { key: 'token', value: 'hunter2' });
  const secret = await call('secrets.get', { key: 'token' });
  out.secretRoundTrip = JSON.stringify(secret.result ?? '').includes('hunter2') ? 'ok' : 'wrong';
  out.upsert2000 = await code('items.upsertMany', {
    items: Array.from({ length: 2000 }, (_, i) => ({ externalId: `e${i}`, item: event(i) })),
  });

  const id = '01900000-0000-7000-8000-000000000000';
  out.deleteNotApproved = await code('items.delete', { ids: [id] });
  out.moveNotApproved = await code('items.move', { ids: [id], directoryId: id });
  out.notifyNotApproved = await code('notifications.show', { title: 'x' });
  out.originNotApproved = await code('network.fetch', { url: 'https://other.example.com/' });
  out.privateAddress = await code('network.fetch', { url: 'https://127.0.0.1/' });
  out.unknownMethod = await code('items.explode', {});
  out.internalMethod = await code('xhost.admin', {});
  out.extraParam = await code('items.query', { limit: 1, sneaky: true });

  const flood = await Promise.all(
    Array.from({ length: 1000 }, () => code('items.query', { limit: 1 })),
  );
  out.floodRefused = flood.filter((c) => c !== 'ok').length;

  // The flood may have used up the write allowance, so wait for it to come back.
  for (let i = 0; i < 100; i++) {
    if ((await code('storage.local.set', { key: 'result', value: out })) === 'ok') return;
    await sleep(200);
  }
}

const commands = {
  'attack.runtime.go': () => void probe(),
  'attack.runtime.spin': () => {
    for (;;);
  },
  'attack.runtime.bloat': () => {
    const hog = [];
    // Capped, so that a host that failed to stop it could not take the computer down.
    setInterval(() => {
      if (hog.length < 96) hog.push(new Uint8Array(16 * 1024 * 1024).fill(1));
    }, 50);
  },
};

self.onmessage = ({ data }) => {
  if (typeof data?.id === 'number') {
    pending.get(data.id)?.(data);
    pending.delete(data.id);
    return;
  }
  if (data?.event === 'host.ping') void call('lifecycle.heartbeat');
  if (data?.event === 'command.run') commands[data.payload.id]?.();
};

void call('lifecycle.ready');
