# @chrono/ai

Pure AI parts: provider interface, normalised types, tool schemas, prompts, evals. Provider adapters live in apps/backend.

**Status:** scaffold only. Implemented by prompt 08/09 (`PROMPTS/`).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
