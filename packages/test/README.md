# @kalends/test

Test tools for extension authors.

| Import              | Use it for                                                                         |
| ------------------- | ---------------------------------------------------------------------------------- |
| `@kalends/test`     | `createMockContext`: the app's own rules, in memory, with a fake clock and network |
| `@kalends/test/app` | `launchApp`: your extension in the real app, driven from a test                    |

See [testing](../../docs/dev/testing.md) for both, and `kalends test` ([command line](../../docs/dev/reference/cli.md)) to run them.

**Published** to npm. Never depends on a private `@kalends/*` package at install time (decision J2).

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
