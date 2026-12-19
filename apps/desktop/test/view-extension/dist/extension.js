/* Test fixture for e2e/smoke.mjs: a status item command, and a worker that echoes its view. */
let next = 0;
const call = (method, params = {}) => self.postMessage({ v: 1, id: ++next, method, params });

self.onmessage = ({ data }) => {
  const payload = data?.payload;
  if (data?.event === 'host.ping') call('lifecycle.heartbeat');
  if (data?.event === 'activate') call('commands.register', { id: 'attack.view.hello' });
  if (data?.event === 'command.run' && payload.id === 'attack.view.hello') {
    call('window.showMessage', { level: 'info', message: 'Hello from the probe' });
  }
  if (data?.event === 'view.message') {
    call('views.postMessage', { viewId: payload.viewId, message: { echo: payload.message } });
  }
};

call('lifecycle.ready');
