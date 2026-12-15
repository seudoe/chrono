/* Trusted bootstrap, injected before everything in an extension view (prompt 05 §10). It holds the
 * port to the app, applies theme tokens and hands the view a two-function transport. */
/* global window, document -- browser globals of the view */
(function () {
  'use strict';
  // CSP does not cover WebRTC. The app window's network is blocked as well; this is the first layer.
  ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport'].forEach(
    function (name) {
      try {
        Object.defineProperty(window, name, { value: undefined });
      } catch {
        // Already locked.
      }
    },
  );

  var port;
  var queued = [];
  var inbox = [];
  var listeners = [];
  function theme(tokens) {
    Object.keys(tokens || {}).forEach(function (name) {
      document.documentElement.style.setProperty(name, tokens[name]);
    });
  }
  function deliver(message) {
    if (message && message.event === 'theme.changed') theme(message.payload.tokens);
    if (listeners.length === 0) inbox.push(message);
    listeners.forEach(function (cb) {
      cb(message);
    });
  }
  function onHandshake(e) {
    var d = e.data;
    if (port || e.source !== window.parent || !d || d.type !== 'kalends-view-port' || !e.ports[0])
      return;
    e.stopImmediatePropagation();
    window.removeEventListener('message', onHandshake, true);
    port = e.ports[0];
    theme(d.tokens);
    port.onmessage = function (m) {
      deliver(m.data);
    };
    queued.splice(0).forEach(function (m) {
      port.postMessage(m);
    });
  }
  window.addEventListener('message', onHandshake, true);

  // Only these keys are passed back, so focus can leave the view and the palette still opens.
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || !port) return;
    var palette = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
    if (!palette && e.key !== 'F6' && e.key !== 'Escape') return;
    e.preventDefault();
    port.postMessage({
      type: 'kalends-view-key',
      key: e.key,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      shiftKey: e.shiftKey,
    });
  });

  Object.defineProperty(window, 'kalendsView', {
    value: Object.freeze({
      postMessage: function (message) {
        if (port) port.postMessage(message);
        else if (queued.length < 100) queued.push(message);
      },
      onMessage: function (cb) {
        listeners.push(cb);
        inbox.splice(0).forEach(cb);
      },
    }),
  });
})();
