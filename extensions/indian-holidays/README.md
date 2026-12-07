# @chrono/ext-indian-holidays

First-party extension: Indian public holidays.

**Status:** scaffold only. Implemented by prompt 11 (`PROMPTS/`).

Built only with the public `@chrono/sdk` (no other `@chrono/*` package, no Node built-ins).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
