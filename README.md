# Kalends

A calendar for events, tasks and deadlines, built around extensions. Everything here runs on your
own computer.

## Setup (once)

Needs Node 24 and pnpm 12.

```sh
pnpm install
pnpm build
```

All commands below run from this folder unless they say otherwise.

## Quick start

Two terminals:

```sh
pnpm start:local                      # 1. server: website, web app and extension store
pnpm --filter @chrono/desktop dev:app # 2. desktop app
```

| What            | Where                          |
| --------------- | ------------------------------ |
| Website         | http://127.0.0.1:8787/         |
| Web app         | http://127.0.0.1:8787/app      |
| Extension store | http://127.0.0.1:8787/store    |
| Developer docs  | http://127.0.0.1:8787/docs     |
| Downloads       | http://127.0.0.1:8787/download |
| Desktop app     | its own window (from step 2)   |

If a port or build is "already in use", an earlier copy is still running. Close it first.

## Accounts

- **People:** on the sign-in page choose "create account" and give a name, email and password. There
  is no mail service, so any code ("Email me a code", "Forgot your password?") is printed in the
  server's terminal.
- **Store admin (testing only):** `admin@gmail.com` / `password`. It is created when the server
  starts, is the only admin, and signs in with the password only. It exists only while the server is
  limited to this computer. Replace it before putting the server online.
- **Google and GitHub sign-in:** off. They appear only if their keys are set.

## The window

Like VS Code: the main view (calendar, settings, an extension's page), the side bar with its
activity bar, and the panel (Details and Assistant). Drag a tab, or right-click it and use "Move
to…". Ctrl+J opens and closes the panel. Signed in, the places of your tabs follow you between
desktop and web.

## The parts

### Server (`apps/backend`)

Accounts, sync, the AI gateway, the website and the extension store.

```sh
pnpm start:local   # build the server and web app, then run
pnpm dev:server    # run the server only, rebuilding on change
```

Settings go in `apps/backend/.env.local`; `.env.example` lists them. Without an AI key the assistant
gives placeholder replies. Data is kept in `apps/backend/data`; delete that folder to start over.

### Website (`apps/backend/site` and `src/site`)

The landing page, download page and developer docs, served by the server in a dark and a light
theme. The docs pages are made from `docs/dev` and `packages/sdk/README.md`, so edit those.

**Releases:** put installers (`.exe`, `.dmg`, `.AppImage`, `.deb`, `.apk`, `.ipa`) in
`apps/backend/data/releases` (or `releases` under `CHRONO_DATA_DIR`). The download page offers the
newest file of each kind at once, and says "coming soon" for the rest.

### Desktop app (`apps/desktop`)

```sh
pnpm --filter @chrono/desktop dev:app   # run, restarting on change
pnpm --filter @chrono/desktop start     # run the last build
pnpm --filter @chrono/desktop package   # make an installer for this system, in release/
```

It works without the server. To sync, sign in from Settings → Account and sync; your browser opens.
Screen capture is `Ctrl+Alt+S` (change it under Settings → Capture). It uses the `dev` profile, so
test data stays apart. `pnpm reset:dev-profile` clears it.

### Web app (`apps/web`)

Served by the server, so `pnpm start:local` is enough. While changing it, run these in two terminals
and reload the page after a change:

```sh
pnpm dev:server
pnpm --filter @chrono/web dev
```

### Extension store

Part of the server, at `/store`.

1. Package an extension (below).
2. Sign in at `/store`, open **Publish**, choose a publisher name and upload the `.chx`. The name
   `chrono`, which the bundled extensions use, is reserved for the admin.
3. Sign in as the admin, open **Approvals** and approve it.
4. In the app (signed in), open Extensions → Explore and install it.

`apps/marketplace-web` is an empty placeholder.

### Bundled extensions (`extensions/`)

`codeforces`, `indian-holidays` and `github`.

```sh
pnpm --filter @chrono/ext-codeforces package   # writes extensions/codeforces/codeforces-<version>.chx
```

Install the file from Extensions → Install from file, or publish it. GitHub first needs your own
client ID: see [its README](extensions/github/README.md).

### Writing an extension

```sh
node packages/create-chrono-extension/dist/bin.js ../my-extension --link .
cd ../my-extension
npm run dev
```

Publishing from the command line: on the store's Publish page make a token, then
`chrono login --token <token>` once and `chrono publish` in the project. Inside this repository
`chrono` is `node packages/cli/dist/bin.js`. Guides are in
[`docs/dev`](docs/dev/getting-started.md).

### Extension library (`packages/sdk`) and test tools (`packages/test`)

`@chrono/sdk` is what extension code imports (types, `time`, `recurrence`, errors). `@chrono/test`
holds the test tools.

| Read                                               | For                                                    |
| -------------------------------------------------- | ------------------------------------------------------ |
| [`packages/sdk/README.md`](packages/sdk/README.md) | the imports and a worked example                       |
| [`docs/dev/testing.md`](docs/dev/testing.md)       | the mock app, network mocks, tests in the real app     |
| [`docs/dev/reference/`](docs/dev/reference/cli.md) | every capability, method, error, command and lint rule |
| [`docs/dev/debugging.md`](docs/dev/debugging.md)   | the extension development window                       |

In an extension project: `npm test` (mock app), `npm run test:app` (real app), `npm run validate`.
In this repository: `pnpm --filter @chrono/sdk test` and `pnpm --filter @chrono/test test`.

### Component workshop (`packages/ui-kit`)

```sh
pnpm --filter @chrono/ui-kit storybook   # http://localhost:6006
```

### Libraries (`packages/`)

`core`, `app`, `host`, `protocol`, `sdk`, `sync`, `ai`, `db`, `api-client`, `interop` and the rest
are used by the parts above; they have nothing to run on their own.

### Mobile (`apps/mobile`)

Not started.

## Checks

```sh
pnpm run ci                          # types, lint, tests, build and the repository checks
pnpm --filter @chrono/backend test   # one package
pnpm --filter @chrono/desktop e2e    # launches the built desktop app
```

Stop any running `dev` command before `pnpm run ci`, or the desktop build refuses to start.

Progress, component by component, is in [PROGRESS.md](PROGRESS.md).
