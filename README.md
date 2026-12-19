# Synqroy

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
  <img alt="Synqroy" src="brand/logo-light.svg" width="280">
</picture>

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
pnpm start:local                      # 1. server: website, web app and extensions catalogue
pnpm --filter @synqroy/desktop dev:app # 2. desktop app
```

| What           | Where                                                   |
| -------------- | ------------------------------------------------------- |
| Website        | http://127.0.0.1:8787/ (goes to /user)                  |
| People         | http://127.0.0.1:8787/user (log in, dashboard)          |
| Web app        | http://127.0.0.1:8787/user/\<name\>/calendar            |
| Developers     | http://127.0.0.1:8787/dev                               |
| Extensions     | http://127.0.0.1:8787/extensions (public catalogue)     |
| Developer docs | http://127.0.0.1:8787/dev/docs                          |
| Downloads      | http://127.0.0.1:8787/download                          |
| Admin          | http://127.0.0.1:8787/admin (type it in; nothing links) |
| Desktop app    | its own window (from step 2)                            |

If a port or build is "already in use", an earlier copy is still running. Close it first.

## Accounts

- **People:** on the sign-in page choose "create account" and give a name, email and password. There
  is no mail service, so any code ("Email me a code", "Forgot your password?") is printed in the
  server's terminal.
- **Developers:** `/dev` has its own sign-up and its own accounts. Anyone can sign up, claim a
  publisher name and upload; an admin approves each extension and can ban a developer.
- **Admins:** list their emails in `SYNQROY_ADMIN_EMAILS`. They open `/admin` (linked from nowhere),
  get a code by email, and stay signed in for one hour.
- **Google and GitHub sign-in:** off. They appear only if their keys are set.

## The window

Like VS Code: the main view (calendar, settings, an extension's page), the side bar with its
activity bar, and the panel (Details and Assistant). Drag a tab, or right-click it and use "Move
to…". Ctrl+J opens and closes the panel. Signed in, the places of your tabs follow you between
desktop and web.

## How it fits together

The diagrams are Mermaid; GitHub draws them. Arrows point from the caller to what it calls.

### The whole system

```mermaid
flowchart LR
  subgraph PC["Your computer"]
    Desktop["Desktop app"]
    Web["Web app, in the browser"]
    LocalDB[("Desktop database<br/>synqroy.db")]
    BrowserDB[("Browser database<br/>SQLite in site storage")]
    Desktop --> LocalDB
    Web --> BrowserDB
  end

  subgraph Server["Server (apps/backend)"]
    API["API, website, catalogue"]
    ServerDB[("Server databases<br/>synqroy-server.db, auth-user.db,<br/>auth-dev.db, auth-admin.db")]
    Files[("Data folder<br/>uploads, packages, releases")]
    API --> ServerDB
    API --> Files
  end

  Desktop -- "sign in, sync, AI, catalogue" --> API
  Web -- "sign in, sync, AI, catalogue" --> API
  API -- "model requests" --> AI["Groq or Gemini"]
  API -- "OAuth" --> IdP["Google, GitHub"]
  Desktop -- "extension requests" --> Sites["Sites an extension lists"]
  API -- "extension requests for the web app" --> Sites
```

- **The calendar lives on the device.** Each app has its own database and works without the server.
- **The server is for what needs one:** accounts, copying data between devices, AI, and the extensions catalogue.
- The two apps never talk to each other. Changes travel through the server.
- AI keys and sign-in secrets stay on the server. Apps never hold them.

### Where the data sits

| Data                                            | Where                                                                         | Written by            |
| ----------------------------------------------- | ----------------------------------------------------------------------------- | --------------------- |
| Your calendar (desktop)                         | `<user data>/profiles/<profile>/synqroy.db`                                   | the data process      |
| Backups (desktop)                               | `backups/` beside that file                                                   | the data process      |
| Sign-in session (desktop)                       | `account.json` beside it, encrypted                                           | the main process      |
| Installed extensions (desktop)                  | `extensions/` beside it                                                       | the extension runtime |
| Your calendar (web)                             | SQLite in the browser's private storage                                       | the data worker       |
| Installed extensions (web)                      | the browser’s IndexedDB                                                       | the extension runtime |
| Session and small settings (web)                | the browser's `localStorage`                                                  | the page              |
| Devices, synced copies, catalogue, AI usage     | `apps/backend/data/synqroy-server.db` (or Postgres)                           | the server            |
| People, passwords, email codes                  | `apps/backend/data/auth-user.db`                                              | the sign-in library   |
| Developers (extension authors)                  | `apps/backend/data/auth-dev.db`                                               | the sign-in library   |
| Admins, their codes and one-hour sessions       | `apps/backend/data/auth-admin.db`                                             | `admins.ts`           |
| Attached files, extension packages, signing key | `apps/backend/data/files`, `packages`, `market-key.pem` (or Supabase Storage) | the server            |
| Installers for the download page                | `apps/backend/data/releases`                                                  | you                   |

The server's database and files are reached only through `src/storage/`, so where they live is a
setting, not code (see [Storage](#storage-the-layer-between-the-server-and-its-data)).
`SYNQROY_DATA_DIR` moves the folder used for SQLite files and disk storage.

### Inside the server

```mermaid
flowchart LR
  Req["Request"] --> App["app.ts (Hono)"]

  App --> Site["site/<br/>landing, download, docs"]
  App --> WebFiles["web.ts<br/>web app at /user/name/calendar"]
  App --> Store["/extensions<br/>browse and review"]
  App --> People["routes/user.ts<br/>/user pages, website login"]
  App --> Dev["routes/dev.ts<br/>/dev uploads and status"]
  App --> SignIn["routes/signin<br/>device sign-in and tokens"]
  App --> Guard{"signed in,<br/>device active?"}

  Guard --> Sync["api<br/>sync, devices, files, layout"]
  Guard --> Ai["ai<br/>chat, voice, capture"]
  Guard --> Market["market<br/>browse, install, review"]
  Guard --> Ext["ext<br/>fetch for web extensions"]

  SignIn --> Auth["auth.ts (Better Auth)<br/>people and developers"] --> AuthDB[("auth-user.db<br/>auth-dev.db")]
  People --> Auth
  Dev --> Auth
  People --> Sessions["people.ts, devs.ts<br/>website sessions, bans"] --> DB
  Store -.reads the /user login.-> Sessions
  Admin["routes/admin.ts<br/>/admin"] --> Admins["admins.ts<br/>listed emails, codes"] --> AdminDB[("auth-admin.db")]
  Sync --> User["data/user.ts<br/>one user's rows only"] --> DB[("synqroy-server.db")]
  Store --> MarketStore["market/<br/>versions, signing, approvals"]
  Market --> MarketStore
  MarketStore --> DB
  MarketStore --> Pkg[("packages/")]
  Ai --> Gateway["providers.ts<br/>limits, fallback"] --> Models["Groq, Gemini"]
```

- `storage/` is the only place that knows which database or file store is in use (see below).
- `data/user.ts` puts the user's id into every query, so one account cannot read another.
- The catalogue signs each approved package; apps check the signature before installing.
- The website has three kinds of account that never mix: people (`/user`), developers (`/dev`) and
  admins (`/admin`). Each has its own cookie, which the other pages ignore. The catalogue has no accounts of
  its own; it reads the people's login.

### Storage: the layer between the server and its data

Nothing in the server imports a database driver. Everything goes through `src/storage/`, which
offers two small interfaces: `Db` (`all`, `get`, `run`, `exec`, `transaction`) and `Blobs` (`put`,
`get`, `delete`). A setting picks what stands behind them.

```mermaid
flowchart LR
  Server["server code<br/>routes, sync, market, accounts"] --> Layer["storage/index.ts<br/>Db and Blobs"]
  Layer --> Sqlite["sqlite.ts<br/>local files (libSQL)"]
  Layer --> Pg["postgres.ts<br/>Supabase, Neon, any Postgres"]
  Layer --> Disk["blobs.ts: disk<br/>data folder"]
  Layer --> Sup["blobs.ts: Supabase Storage<br/>private bucket"]
  Sqlite -. copied every few minutes .-> Backup["backup.ts"] -.-> Sup
  Backup -. restored on an empty disk .-> Sqlite
```

| Setting                                                                | Meaning                                                                                            |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `SYNQROY_DB=sqlite` (default)                                          | four SQLite files in `SYNQROY_DATA_DIR`                                                            |
| `SYNQROY_DB=postgres` + `SYNQROY_DATABASE_URL`                         | one Postgres database; tables are prefixed `u_`, `d_`, `a_` per kind of account                    |
| `SYNQROY_FILES=disk` (default)                                         | packages, people's files and the signing key in the data folder                                    |
| `SYNQROY_FILES=supabase` + `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | the same, in a private Supabase Storage bucket                                                     |
| `SYNQROY_BACKUP_MINUTES`                                               | SQLite files copied to file storage this often; default 10 when SQLite is used with Supabase files |

- **Switching databases:** Neon works with the Postgres setting and no code change. Another database
  (Turso, for example) needs one new driver file in `storage/` that implements `Db`.
- **One SQL, two engines:** queries use `?` placeholders and the common subset of SQL. The few
  differences (reading a JSON key, 64-bit numbers, auto-numbering) sit behind `Db`.
- **Not used:** Supabase's sign-in. Google, LinkedIn and GitHub are set up directly (see Accounts).
- **Backup trade-off:** with SQLite and a host that wipes its disk, up to one interval of changes can
  be lost if the host stops without warning. A normal stop (`SIGTERM`) makes one last copy first.
  Choose Postgres when that is not acceptable.
- **Tests:** the same 118 server tests run on SQLite (`pnpm --filter @synqroy/backend test`) and on
  Postgres (`pnpm --filter @synqroy/backend test:pg`, an in-process Postgres engine). Supabase Storage
  is tested against a stand-in; neither it nor a real Supabase database has been tried.

### Inside the desktop app

```mermaid
flowchart TB
  subgraph Renderer["Window (renderer, sandboxed)"]
    UI["Screens: @synqroy/app/ui + @synqroy/ui-kit"]
    View["Extension views (sandboxed frames)"]
  end
  Preload["preload: window.synqroy"]

  subgraph Main["Main process"]
    Router["router: checks every call"]
    Account["account and sync"]
    Assistant["assistant"]
    Capture["screen capture and tray"]
    Alerts["alerts"]
    Runtime["extension runtime"]
  end

  subgraph Data["Data process"]
    Service["DataService"]
    DB[("synqroy.db")]
    Service --> DB
  end

  Hosts["Extension hosts<br/>one hidden window each"]

  UI --> Preload --> Router
  Router --> Service
  Router --> Account
  Router --> Assistant
  Router --> Runtime
  Account --> Service
  Assistant --> Service
  Capture --> Service
  Alerts --> Service
  Hosts -- "messages" --> Runtime --> Service
  View -- "messages" --> UI
  Account --> Server["Server"]
  Assistant --> Server
  Capture --> Server
```

- The window cannot open files or the database. It can only call the listed `window.synqroy` methods.
- The data process is the only one that opens `synqroy.db`.
- After a write it announces the change; the screens, alerts, extensions and sync react to it.

### Inside the web app

```mermaid
flowchart TB
  subgraph Tab["Browser tab"]
    UI["Same screens as desktop"]
    Bridge["bridge.ts: window.synqroy"]
    Ctl["account, sync, assistant, alerts"]
    Runtime["extension runtime"]
    Frames["Extension hosts<br/>hidden sandboxed frames"]
    UI --> Bridge
    Bridge --> Ctl
    Bridge --> Runtime
    Frames --> Runtime
  end
  subgraph Worker["Web worker"]
    Service["DataService"] --> DB[("SQLite (WebAssembly)<br/>private site storage")]
  end
  Bridge --> Service
  Ctl --> Service
  Runtime --> Service
  Ctl --> Server["Server"]
  Runtime -- "network requests" --> Server
```

- It runs the desktop app's screens, data service and extension runtime. Only the "platform" under
  them differs: a worker instead of a process, a frame instead of a hidden window.
- A browser blocks most cross-site requests, so the server makes them for extensions. That needs a
  signed-in user.
- No screen capture, and background jobs run only while a tab is open.

### Extensions

```mermaid
flowchart LR
  subgraph Project["Your extension project"]
    Code["code + manifest.json<br/>imports @synqroy/sdk"]
  end
  Code -- "synqroy package" --> Chx[".chx file"]
  Chx -- "synqroy publish" --> Store["Store: review and approve"]
  Store -- "signed download" --> Installer
  Chx -- "install from file" --> Installer["Installer in the app<br/>shows what it asks for"]
  Installer --> Host["Sandbox runs the code"]
  Host -- "call" --> Router["Router: is this allowed?"]
  Router --> Data["DataService"]
  Router --> Net["Network broker: listed sites only"]
```

- An extension never gets the database, files or the network directly. Every call goes through the
  router, which checks what you granted.
- `@synqroy/protocol` defines the calls and the manifest, so the SDK and the apps agree.
- `@synqroy/test` gives extension authors a mock app to test against.

### Sync

```mermaid
sequenceDiagram
  participant A as Device A
  participant S as Server
  participant B as Device B
  A->>A: save to its own database, queue the change
  A->>S: push queued changes
  S->>S: apply for this user, number it
  S-->>B: "something changed" (live connection)
  B->>S: pull everything after my last number
  S-->>B: changes
  B->>B: merge into its own database
```

- Offline changes wait in the queue and go up later.
- The merge rules are in `packages/sync`, used by both the apps and the server.

### Assistant and capture

```mermaid
flowchart LR
  You["You type, speak or capture"] --> Device["App: assistant or capture"]
  Device -- "text, audio or picture" --> Server --> Model["AI model"]
  Model -- "asks for a tool" --> Server --> Device
  Device -- "runs the tool" --> DB[("local database")]
```

- The model never reaches your database. It asks, and the app on your device does the reading or
  writing.
- AI needs a signed-in user, and each user has daily limits.

### Shared packages

```mermaid
flowchart BT
  core["core: dates, repeats, permissions"]
  protocol["protocol: extension contract"] --> core
  sync["sync: merge rules"] --> protocol
  host["host: local database, extension rules"] --> protocol
  ai["ai: assistant loop, tools"] --> core
  apiclient["api-client: calls to the server"]
  uikit["ui-kit: components"] --> core
  app["app: screens, data service, runtime"] --> uikit
  app --> host
  app --> sync
  app --> ai
  app --> apiclient
  desktop["apps/desktop"] --> app
  web["apps/web"] --> app
  backend["apps/backend"] --> host
  backend --> sync
  backend --> ai
  sdk["sdk: what extensions import"] --> protocol
  cli["cli: synqroy command"] --> protocol
  test["test: mock app"] --> sdk
  test --> host
```

An arrow here means "depends on". Only the main ones are drawn.

## The parts

### Server (`apps/backend`)

Accounts, sync, the AI gateway, the website and the extensions catalogue.

```sh
pnpm start:local   # build the server and web app, then run
pnpm dev:server    # run the server only, rebuilding on change
```

Settings go in `apps/backend/.env.local`; `.env.example` lists them. Without an AI key the assistant
gives placeholder replies. By default data is kept in `apps/backend/data`; delete that folder to start
over. To keep it somewhere that survives a restart, set the storage options above.

**Keeping a hosted server awake:** when `SYNQROY_PUBLIC_URL` is a public address, the server calls its
own `/v1/health` every 10 minutes (`SYNQROY_KEEP_ALIVE_MINUTES`, 0 to turn off). It cannot wake a
server that has stopped, so also have something outside call that address.

### Website (`apps/backend/site` and `src/site`)

The landing page, download page and developer docs, served by the server in a dark and a light
theme. The docs pages are made from `docs/dev` and `packages/sdk/README.md`, so edit those.

**Releases:** put installers (`.exe`, `.dmg`, `.AppImage`, `.deb`, `.apk`, `.ipa`) in
`apps/backend/data/releases` (or `releases` under `SYNQROY_DATA_DIR`). The download page offers the
newest file of each kind at once, and says "coming soon" for the rest.

### Desktop app (`apps/desktop`)

```sh
pnpm --filter @synqroy/desktop dev:app   # run, restarting on change
pnpm --filter @synqroy/desktop start     # run the last build
pnpm --filter @synqroy/desktop package   # make an installer for this system, in release/
```

One address is used everywhere: `SYNQROY_PUBLIC_URL` in `apps/backend/.env.local`. The server uses it
for sign-in links and cookies, and `pnpm --filter @synqroy/desktop package` packs the same address into
the installer as the server it talks to first. (`SYNQROY_SERVER` overrides it for one build; people
can still type a different server in Settings → Account.) Then copy the installer into the server's `data/releases`.

It works without the server. To sync, sign in from Settings → Account and sync; your browser opens.
Screen capture is `Ctrl+Alt+S` (change it under Settings → Capture). It uses the `dev` profile, so
test data stays apart. `pnpm reset:dev-profile` clears it.

### Web app (`apps/web`)

Served by the server, so `pnpm start:local` is enough. While changing it, run these in two terminals
and reload the page after a change:

```sh
pnpm dev:server
pnpm --filter @synqroy/web dev
```

### Extensions catalogue

Part of the server, at `/extensions`. Anyone can browse it; people log in with their `/user` account to
write reviews.

1. Package an extension (below).
2. Sign up at `/dev`, choose a publisher name under Settings and upload the `.chx` on the Extensions
   page. The name `synqroy`, which the bundled extensions use, is reserved.
3. An admin signs in at `/admin` (an address listed in `SYNQROY_ADMIN_EMAILS`) and approves it.
4. In the app (signed in), open Extensions → Explore and install it. Reviews are written on
   `/extensions`, signed in with the `/user` login.

`apps/marketplace-web` is an empty placeholder.

### Bundled extensions (`extensions/`)

`codeforces`, `indian-holidays` and `github`.

```sh
pnpm --filter @synqroy/ext-codeforces package   # writes extensions/codeforces/codeforces-<version>.chx
```

Install the file from Extensions → Install from file, or publish it. GitHub first needs your own
client ID: see [its README](extensions/github/README.md).

### Writing an extension

Extension authors install one package, `synqroy` (`packages/synqroy`). It bundles the command line,
the scaffolder, the SDK, the test tools and the lint rules, so it is the only one that goes on npm.
It is [on npm](https://www.npmjs.com/package/synqroy):

```sh
mkdir my-extension && cd my-extension
npm install synqroy
npx synqroy create-extension
npx synqroy dev
```

Publishing from the command line: on `/dev/<name>/access-tokens` make a token, then
`npx synqroy login --token <token>` once and `npx synqroy publish` in the project (for a server you
run yourself, add `--server <address>` to `login`). Guides are in
[`docs/dev`](docs/dev/getting-started.md).

### Extension library (`packages/sdk`) and test tools (`packages/test`)

`@synqroy/sdk` is what extension code imports (types, `time`, `recurrence`, errors) and
`@synqroy/test` holds the test tools. Authors get them as `synqroy/sdk` and `synqroy/test`.

| Read                                               | For                                                    |
| -------------------------------------------------- | ------------------------------------------------------ |
| [`packages/sdk/README.md`](packages/sdk/README.md) | the imports and a worked example                       |
| [`docs/dev/testing.md`](docs/dev/testing.md)       | the mock app, network mocks, tests in the real app     |
| [`docs/dev/reference/`](docs/dev/reference/cli.md) | every capability, method, error, command and lint rule |
| [`docs/dev/debugging.md`](docs/dev/debugging.md)   | the extension development window                       |

In an extension project: `npx synqroy test` (mock app), `npx synqroy test --driver` (real app),
`npx synqroy validate`.
In this repository: `pnpm --filter @synqroy/sdk test` and `pnpm --filter @synqroy/test test`.

### Component workshop (`packages/ui-kit`)

```sh
pnpm --filter @synqroy/ui-kit storybook   # http://localhost:6006
```

### Libraries (`packages/`)

Used by the parts above; they have nothing to run on their own. See
[how they depend on each other](#shared-packages). `db` and `interop` are still empty placeholders.

### Mobile (`apps/mobile`)

Not started.

## Checks

```sh
pnpm run ci                          # types, lint, tests, build and the repository checks
pnpm --filter @synqroy/backend test   # one package
pnpm --filter @synqroy/backend test:pg   # the server tests again, on Postgres
pnpm --filter @synqroy/desktop e2e    # launches the built desktop app
```

Stop any running `dev` command before `pnpm run ci`, or the desktop build refuses to start.

Progress, component by component, is in [PROGRESS.md](PROGRESS.md).
