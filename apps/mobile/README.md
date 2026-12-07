# apps/mobile

**Phase 3.** Placeholder only: no `package.json` yet (prompt 01 §3).

The mobile apps will reuse the pure packages (`core`, `interop`, `protocol`, `sync`, `ai`)
unchanged. That is why CI bundles those packages for the browser and fails on any Node built-in
import (`pnpm check:browser`).
