# @synqroy/config

Shared configuration for the whole monorepo. Private.

| Export                        | What                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `@synqroy/config`             | `BRAND` tokens, `redact()` and friends, `createConsoleLogger()`, `loadConfig()`              |
| `@synqroy/config/brand.json`  | The same brand tokens for non-TS consumers (a test keeps them in sync)                       |
| `@synqroy/config/eslint`      | `synqroyEslintConfig({ rootDir })`: the flat config used by the repo root `eslint.config.js` |
| `@synqroy/config/vitest`      | `synqroyVitestConfig({ name, ... })`: the per-package Vitest preset                          |
| `tsconfig/lib.json`           | Pure libraries (no Node or DOM types)                                                        |
| `tsconfig/node.json`          | Node programs (backend, CLI, tools)                                                          |
| `tsconfig/react.json`         | React UI (DOM types, JSX)                                                                    |
| `tsconfig/electron-main.json` | Electron main and preload                                                                    |

The brand values are placeholders (decision log §E). Never hard-code the product name, npm
scope, CLI name, package extension, protocol or app id anywhere else.

`src/` is pure: it may be imported by `@synqroy/core`, so it must run unchanged in Node, browsers,
workers and React Native.
