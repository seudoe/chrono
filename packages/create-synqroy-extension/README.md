# create-synqroy-extension

Unscoped on purpose: `npm create synqroy-extension` resolves to the npm package `create-synqroy-extension` (prompt 07). It is the one exception to the `@synqroy/<folder>` naming rule.

Scaffolder: `npm create synqroy-extension`.

**Status:** scaffold only. Implemented by prompt 07 (`PROMPTS/`).

**Published** to npm. Never depends on a private `@synqroy/*` package at install time (decision J2).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
