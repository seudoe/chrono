# @kalends/template

Copy this folder to add a package. Then:

1. Rename the folder and set `name` in `package.json` to `@kalends/<folder>`.
2. Replace `description`, `src/index.ts` and the test.
3. If the package is **not** pure (needs Node, DOM, React or Electron), switch `tsconfig.json`
   to the matching base in `packages/config/tsconfig/` and the `platform` in `tsup.config.ts`.
4. Add the package's row to the dependency rules: `.dependency-cruiser.cjs` and
   `CONTRIBUTING.md`. If it is pure, also add it to `PURE_PACKAGES` in
   `tools/scripts/check-browser-bundle.mjs` and to the `PURE` list in
   `packages/config/eslint/index.js`.
5. Run `pnpm install`.

No other edits are needed: build, typecheck, lint and test work as soon as the folder exists.
CI proves this with `pnpm check:template`.
