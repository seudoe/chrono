/* Trusted bootstrap (prompt 05 §5.3). A dumb relay between the extension worker and the port that
 * main holds. It has no logic and no privileges; it only checks message sizes. */
/* global window, Worker -- browser globals of the bootstrap page */
(function () {
  'use strict';
  var MAX = 1024 * 1024;
  var started = false;
  function size(v) {
    try {
      return JSON.stringify(v).length;
    } catch {
      return Infinity;
    }
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (started || e.source !== window || !d || d.type !== 'kalends-ext-port' || !e.ports[0])
      return;
    started = true;
    var port = e.ports[0];
    var init = d.init;
    var worker = new Worker('kalends-ext://' + init.id + '/' + init.main, {
      type: 'module',
      name: init.id,
    });
    worker.onmessage = function (m) {
      if (size(m.data) > MAX) {
        port.postMessage({ v: 1, event: 'host.oversize', payload: {} });
        return;
      }
      port.postMessage(m.data);
    };
    worker.onerror = function (ev) {
      port.postMessage({
        v: 1,
        event: 'host.workerError',
        payload: { message: String(ev.message || 'error').slice(0, 300) },
      });
    };
    port.onmessage = function (m) {
      if (size(m.data) > MAX) return;
      worker.postMessage(m.data);
    };
    port.start();
    setInterval(function () {
      worker.postMessage({ v: 1, event: 'host.ping', payload: {} });
    }, init.pingEveryMs || 5000);
    port.postMessage({ v: 1, event: 'host.started', payload: {} });
  });
})();
