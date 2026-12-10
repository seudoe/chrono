# Threat model: extension host

The attacker is an installed extension running any JavaScript it likes. Assets: the user's items,
other extensions' data, secrets, the machine, and the network.

| Guarantee             | Defence                                                                                                                                                                                                                | Evidence                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| G1 no host access     | sandboxed window, module worker, no Node or Electron globals, CSP without eval                                                                                                                                         | `test/attack.test.ts`                                     |
| G2 no direct network  | session blocks every request outside its own origin; `network.fetch` broker with an origin allowlist, private-address blocking, pinned IP, per-redirect checks; extension links are never handed to the system browser | `attack.test.ts`, `network.test.ts`, `transport.test.ts`  |
| G3 identity           | the MessagePort held by main is the identity; params are strict, so a smuggled id is rejected                                                                                                                          | `supervisor.test.ts`, `runtime.test.ts`                   |
| G6 storage separation | per-extension non-persistent partition, wiped between activations; storage keyed by the port's id                                                                                                                      | `attack.test.ts`, `extData.test.ts`                       |
| G7 revocation         | registry updated before anything is awaited; the data service re-reads status and permission inside the write transaction                                                                                              | `extData.test.ts`, `manager.test.ts`, `runtime.test.ts`   |
| G8 resource limits    | per-class rate limits, 64 requests in flight, message size cap, heartbeat, memory limit, quarantine after 3 crashes in 10 minutes                                                                                      | `router.test.ts`, `supervisor.test.ts`, `runtime.test.ts` |
| G9 package safety     | own ZIP reader that rejects traversal, links, bombs and name tricks; nothing is written before consent                                                                                                                 | `archive.test.ts`, `installer.test.ts`, `manager.test.ts` |

## Views and sign-in

- A view is an opaque-origin frame with no Node, no app bridge, no storage and no network, and can
  only call read methods (`e2e/smoke.mjs`).
- Sign-in tokens live under a key prefix `secrets.*` refuses, are attached only to approved origins
  and are dropped on a redirect to another origin (`auth.test.ts`, `network.test.ts`).

## Residual risks

- A provider in a manifest can point anywhere; the consent screen shows its host, and the user
  decides.

- Only Windows was tested. Containment on macOS and Linux is unverified.
- Packages are not signed. A ZIP or folder is trusted as far as the user trusts its source.
- An extension with `items.read.*` and `network` can send what it reads to an approved origin. The
  consent screen states this; nothing technical prevents it.
- Within its rate limit an extension can still keep the data service busy (a filtered query that
  matches nothing scans every item).
- Resolved addresses are checked and pinned, but a public server can itself proxy to anywhere.
- Sustained CPU use inside the worker is only noticed if it stops the heartbeat.
- The attack suite uses hand-written fixtures. No fuzzing or independent review has been done.
