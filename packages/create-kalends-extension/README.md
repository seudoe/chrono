# create-kalends-extension

Unscoped on purpose: `npm create kalends-extension` resolves to the npm package `create-kalends-extension` (prompt 07). It is the one exception to the `@kalends/<folder>` naming rule.

Scaffolder: `npm create kalends-extension`.

**Status:** scaffold only. Implemented by prompt 07 (`PROMPTS/`).

**Published** to npm. Never depends on a private `@kalends/*` package at install time (decision J2).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
