# @kalends/protocol

RPC message schemas shared by the SDK and the extension host.

**Status:** scaffold only. Implemented by prompt 06 (`PROMPTS/`).

**Published** to npm. Never depends on a private `@kalends/*` package at install time (decision J2).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
