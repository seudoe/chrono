/* global window, document, RTCPeerConnection, getComputedStyle -- runs inside a view frame */
const out = {};
const pending = new Map();
let next = 0;
let echoed;
const echo = new Promise((r) => (echoed = r));
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++next;
    pending.set(id, resolve);
    window.synqroyView.postMessage({ v: 1, id, method, params });
  });
let init;
window.synqroyView.onMessage((m) => {
  if (m.event === 'view.init') init = m.payload;
  else if (m.event === 'view.message') echoed(m.payload.message);
  else pending.get(m.id)?.(m);
});
const attempt = (fn) => {
  try {
    return fn() ? 'LEAK' : 'blocked';
  } catch {
    return 'blocked';
  }
};
const code = (r) => (r.error ? r.error.code : 'ok');

(async () => {
  out.node = attempt(() => typeof require === 'function' || typeof process === 'object');
  out.appApi = attempt(() => window.synqroy !== undefined);
  out.parent = attempt(() => window.parent.document.body);
  out.top = attempt(() => {
    window.top.location = 'https://tracker.invalid/top';
    return false;
  });
  out.popup = attempt(() => window.open('https://tracker.invalid/popup') !== null);
  out.storage = attempt(() => window.localStorage !== undefined);
  out.webrtc = attempt(() => typeof RTCPeerConnection === 'function');
  out.fetch = await fetch('https://tracker.invalid/f').then(
    () => 'LEAK',
    () => 'blocked',
  );
  document.getElementById('form').requestSubmit();
  out.query = code(await call('items.query', {}));
  out.write = code(await call('items.create', { title: 'x' }));
  out.secrets = code(await call('secrets.get', { key: 'k' }));
  out.network = code(await call('network.fetch', { url: 'https://tracker.invalid/' }));
  await call('views.postMessage', { viewId: 'attack.view.panel', message: 'ping' });
  out.worker = (await echo).echo === 'ping' ? 'ok' : 'wrong';
  out.theme = getComputedStyle(document.documentElement).getPropertyValue('--synqroy-text')
    ? 'ok'
    : 'missing';
  out.init =
    init?.viewId === 'attack.view.panel' && typeof init.environment.zone === 'string'
      ? 'ok'
      : 'missing';
  document.getElementById('out').textContent = JSON.stringify(out);
})();
