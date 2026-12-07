# tools/

Repo scripts. Each is plain Node ESM, run from the repo root.

| Script                             | Root command              | What it checks or does                                                                                             |
| ---------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `scripts/check-browser-bundle.mjs` | `pnpm check:browser`      | Bundles each pure package for `platform: 'browser'`; fails on any Node built-in import (prompt 01 §3)              |
| `scripts/check-published.mjs`      | `pnpm check:published`    | Packs each publishable package, installs the tarballs into an empty project and imports them (decision J2)         |
| `scripts/check-template.mjs`       | `pnpm check:template`     | Copies `packages/_template` to a new package and proves it builds, typechecks, lints and tests with no other edits |
| `scripts/reset-dev-profile.mjs`    | `pnpm reset:dev-profile`  | Deletes the dev profile folder (never the production profile)                                                      |
| `scripts/rm.mjs`                   | (package `clean` scripts) | Cross-platform `rm -rf`                                                                                            |
| `scripts/clean-root.mjs`           | `pnpm clean`              | Removes root caches                                                                                                |
| `scripts/dev-profile.mjs`          | -                         | Single source for the dev profile path                                                                             |
