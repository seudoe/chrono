# @synqroy/cli

Command-line tool for building, running and packaging extensions.

**Status:** scaffold only. Implemented by prompt 07 (`PROMPTS/`).

**Published** to npm. Never depends on a private `@synqroy/*` package at install time (decision J2).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
