# ADR 0010: Extension worker containment (spike S1)

Status: Accepted (prompt 05 §2.2)

## Decision

An extension's logic runs in a dedicated module Worker inside a hidden, sandboxed `BrowserWindow`
(partition `ext:<id>`, not `persist:`). Containment is made of four layers and each one is tested by
`apps/desktop/test/attack.test.ts` against the real window:

1. **Response CSP on the worker script**: `default-src 'none'; script-src synqroy-ext://<id>
'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'`. This alone blocks `fetch`, XHR,
   WebSocket, EventSource, WebTransport, `importScripts`, remote `import()`, nested and blob workers,
   `eval` and `new Function`.
2. **`session.webRequest.onBeforeRequest`** cancels everything that is not `synqroy-ext://<id>/`.
3. **Per-partition protocol handler** that only serves the window's own id (another extension's
   files return 403 even if the CSP were bypassed).
4. **Storage wipe**: the partition is cleared when a host opens and when it closes. Without this an
   in-memory partition lives as long as the app process and IndexedDB survived an idle shutdown
   (found by the first run of the suite).

## Deviation from the prompt (record in the decision log)

The prompt serves the bootstrap from `synqroy-ext-host://<id>/host.html` and the worker from
`synqroy-ext://<id>/…`. A Worker must be same-origin with the page that creates it, so that cannot
work. The bootstrap is served from a **reserved path of the same origin**, `synqroy-ext://<id>/__host/`,
from the app (never from the package). Packages cannot contain a `__host` entry (the installer
refuses it). Its CSP allows `script-src synqroy-ext://<id>/__host/` and `worker-src synqroy-ext://<id>`
only. One scheme, no `synqroy-ext-host`.

## Results (Electron 45, Windows 11)

26 attacks across two activations plus a second extension holding data: all blocked or absent; a
local HTTP listener received 0 requests; the victim's IndexedDB is invisible; nothing persists.
macOS and Linux were not run in this session (CI matrix item, see PROGRESS).
