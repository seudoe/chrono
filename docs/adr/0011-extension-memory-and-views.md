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
running. The memory kill is covered by a unit test with a fake reading, not by a real memory bomb.

## S2: view isolation

Not run. Extension views are not implemented, so `views.*` methods answer "not available" and no
extension HTML is ever loaded. The `chrono-ext://` UI content security policy exists in
`serve.ts` but is unproven. Run S2 before shipping views.
