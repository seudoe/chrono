# 0011 — Extension host memory (S3) and view isolation (S2)

Status: accepted for the prototype. 2026-12-10.

## S3: memory

Measured on Windows 11 with `test/runtime.test.ts`: one running extension host (a hidden sandboxed
window plus its worker) has a working set of about 83 MB after writing 2000 items. Cold activation
was 158–200 ms and RPC round trips had a p95 of 0.4 ms. One run, one machine; the first, uncached
activation after a build took 784 ms.

Decision: keep one process per extension (isolation is what makes G1, G2 and G7 simple), cap
running hosts at 4, shut idle hosts down after 5 minutes, warn at 256 MB and kill at 512 MB.
Four busy hosts cost roughly 330 MB, so the tray-idle budget only holds because hosts do not stay
running. `test/runtime.test.ts` ends a real memory hog and an endless loop.

## S2: view isolation

Run on Windows. Each sandboxed extension frame got its own process, and the app stayed responsive
while two views spun. Decision: views are `iframe sandbox="allow-scripts"` inside the app window.

The content security policy does not cover WebRTC, and removing the constructor in the view is
bypassed by a nested `srcdoc` frame. The app window therefore uses a dead proxy and no direct UDP.
The app itself needs no network in that window; if that changes, this must be revisited.
