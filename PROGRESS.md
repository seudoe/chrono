# Chrono — progress log

Living log of what is built, what broke, and how it was fixed. Update it at the end of every
component (and when something notable happens mid-way). Newest component last.

- **Source of truth for decisions:** `../PROMPTS/00-decision-log.md` (sections A–N; my
  implementation decisions are **N1–N17**, all PROPOSED until you confirm or overrule them).
- **Prompts:** `../PROMPTS/01-…` to `10-…`, one per component.
- **Commits:** Conventional Commits, one per verified step (`git log --oneline`).

## What Chrono is

An **extension-based calendar**. The core app knows about items (events, tasks, deadlines,
reminders, logs, calendar periods), directories, sharing and recurrence. Everything else
(GitHub, Codeforces and holiday calendars, AI assistant, capture tool) comes through extensions
built on a public SDK.

```
apps/        desktop (Electron), web, backend, marketplace-web, mobile
packages/    core (domain library), interop (ICS/CSV/JSON), protocol, sdk, sync, db, ui-kit,
             ai, api-client, cli, create-chrono-extension, eslint-plugin, test, config, _template
extensions/  github, codeforces, indian-holidays (first-party)
tools/       repo scripts + golden test generators (never shipped)
```

`@chrono/core` is the heart: pure TypeScript, no I/O, runs in Node, Electron and browsers.
Every other package builds on it.

## Status at a glance

| #     | Component                                                           | Status                                           |
| ----- | ------------------------------------------------------------------- | ------------------------------------------------ |
| 01    | Repo conventions & tooling                                          | **Done**, with leftovers (see below)             |
| 02    | Core domain library (`packages/core`) + interop                     | **In progress**: milestones 1–3 done; 4–11 to do |
| 03    | UI kit                                                              | Not started (next)                               |
| 04–10 | Desktop app, extension host, SDK, dev tooling, backend, AI, capture | Not started                                      |

Checks currently green: `pnpm run ci` (typecheck, lint, test and build of every package via
turbo, plus boundary rules, browser bundle and the `@security` tests), `pnpm check:published`
and `pnpm bench`.

---

## Component 01: Repo conventions & tooling

### Idea

A strict monorepo where mistakes are caught by tools, not reviewers. Packages type-check, lint
and test straight from source (no build step needed), boundaries between packages are enforced,
and published packages are checked as real npm installs.

### What was built

- **Workspace:** pnpm 12 (install policy in `pnpm-workspace.yaml`, versions pinned through the
  catalog), turbo 2, TypeScript 6.0.3 strict (`tsconfig.base.json`), Node `.nvmrc` 26.14.0
  (engines also accept 24.11+).
- **Source resolution:** each package exports an `@chrono/source` condition pointing at
  `src/index.ts`. tsconfig `customConditions` and vitest use it, so nothing needs building first.
  `publishConfig.exports` removes it for npm.
- **`@chrono/config`:**
  - brand tokens
  - shared ESLint config (`chronoEslintConfig`)
  - vitest preset (`chronoVitestConfig`, with coverage thresholds)
  - tsconfig presets (lib, node, react, electron-main)
  - redaction helpers for logs/secrets, a console logger, env loading (`loadConfig`)
- **Lint rules:**
  - `Date` banned in core/interop/sync except `core/src/time`
  - the Temporal polyfill importable only in `core/src/time/temporal.ts`
  - no `export *`
  - eslint-disable needs a reason
  - no literal UI strings in JSX
- **Boundaries:** `.dependency-cruiser.cjs`:
  - a rules table per package
  - apps can't import each other
  - extensions may import only the SDK
  - no cycles, no unresolvable imports

  A **self-test** plants one violation per rule and proves each fires.

- **Checks:**
  - `check:browser`: browser packages bundle without Node built-ins
  - `check:published`: sdk/protocol/test/cli/eslint-plugin/create-chrono-extension are packed,
    installed standalone, imported and type-checked
- **Git hooks:** lefthook pre-commit (prettier + lint) and commit-msg (commitlint), plus
  changesets.
- **Scaffolds:** all 20 packages/apps/extensions with a minimal tested entry point.
  CLI-style packages split into a tested `main.ts` and a thin `bin.ts`.

### Errors hit and how they were fixed

| Problem                                                                                                                                   | Fix                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ESLint 9 deprecated                                                                                                                       | Moved to ESLint 10. `eslint-plugin-react` and `jsx-a11y` only declare peers up to 9, so a recorded peer override allows 10, and a test proves both plugins still fire (N1). |
| TypeScript 7 incompatible with typescript-eslint (needs < 6.1)                                                                            | Pinned TS 6.0.3 (N1).                                                                                                                                                       |
| `jsx-no-literals` flagged `src` attributes                                                                                                | `ignoreProps: true` plus a `no-restricted-syntax` rule just for literal `aria-label`/`alt`/`title`/`placeholder`/`label`. Preset spreads moved before `files`.              |
| ESLint `lintText` on virtual probe files failed                                                                                           | `allowDefaultProject` with an absolute `defaultProject`. The probe tsconfig needed at least one real input file.                                                            |
| Coverage failed on `bin.ts` entry files                                                                                                   | Logic moved to `main.ts` (tested). `bin.ts` and `index.ts` (re-exports only) excluded from coverage, so no logic may live in `index.ts`.                                    |
| tsup `.d.ts` didn't inline `@chrono/core` types into published packages                                                                   | Added a top-level `"types"` field to every library package (N-J2 bundling).                                                                                                 |
| dependency-cruiser: `extensionAlias` rejected; "unsafe regex" error                                                                       | Removed the option; rewrote the regex without nested quantifiers.                                                                                                           |
| Excluding `node_modules` in depcruise **silently disabled every third-party rule**                                                        | Stopped excluding it, and added the self-test so a dead rule can never pass again.                                                                                          |
| `check-published` printed a DEP0190 warning                                                                                               | Spawn a pre-quoted command string with `shell: true`.                                                                                                                       |
| `npm create chrono-extension` needs an unscoped name                                                                                      | Package is `create-chrono-extension`, the one exception to `@chrono/*` (N2).                                                                                                |
| **`pnpm test:security` never ran:** the script named `vitest.security.config.ts`, the file is `.js` (found during 02, fixed in `e05af25`) | Script and comment fixed. 6 security tests now run in CI. Earlier "all green" reports did not include this step.                                                            |
| `pnpm ci` runs pnpm's built-in clean install, not our script                                                                              | Use `pnpm run ci`.                                                                                                                                                          |

### Leftovers from 01 (not done yet)

- `check-template.mjs` script
- GitHub Actions: `ci.yml`, plus skeletons for `e2e.yml` and `perf.yml` (should run `pnpm bench`)
- `.env.example` for `apps/backend` and `apps/desktop`
- ADRs 0001–0008 with the pinned-versions table
- README, CONTRIBUTING, SECURITY, LICENSE

---

## Component 02: Core domain library (`packages/core`)

### Idea

One pure, deterministic library that every surface (desktop, web, backend, extensions) shares,
so a calendar computes identically everywhere:

- **Time is never ambiguous:** UTC instants plus IANA zones, Temporal under the hood.
- **Everything is validated:** zod schemas that validate but never transform (N7).
- **Expected failures are values:** `Result<T, DomainError>` with a registered error-code list,
  never thrown exceptions.
- **Clock and ID generator are injected,** so tests are reproducible.

### Done: milestone 1, time / ids / result (`9725d19`, `7287fa8`)

- **`result/`**:
  - `ok`, `err`, `domainError`, `ERROR_CODES` (15 codes), `isErrorCode`, `assertNever`,
    `invariant`
- **`ids/`**:
  - branded ids (ItemId, DirectoryId, …), `InstallationId` = `publisher.name`
  - monotonic UUIDv7 generator (12-bit counter); a sequential generator for tests
- **`time/`**:
  - **Instants and dates:** `Instant` (canonical UTC string, ms precision), `PlainDate`,
    `IanaZone`, and their parse/compare helpers
  - **Zone conversion:** `toZoned`/`fromZoned`, and `resolveLocal`, where a DST gap shifts
    forward with the flag `dst-gap` and an ambiguous time takes the earlier instant
  - **Durations:** calendar and exact kinds
  - **Windows and periods:** `Window`, overlap helpers, window↔date-range conversion
  - **Clock:** injectable `Clock`, with `FixedClock` for tests
  - **`civil.ts`:** allocation-free calendar math on epoch days
  - **`zone-rules.ts`:** per-zone transition tables cached in 20-year blocks, plus a memo of
    recent offset intervals

  Both fast paths are **differential-tested against Temporal**.

### Done: milestone 2, model (`68902ad`)

- `limits.ts`: every size limit in one place (N8).
- Primitive schemas (instants, dates, zones, durations, colours, text with a control-char ban,
  URLs, JSON).
- Principals, grants, read/write levels → capabilities.
- `Item`:
  - temporal shapes: moment / interval / calendar period
  - recurrence: rule or interval
  - metadata namespaces, source
  - recurrence exceptions
- Entities: directories, tracker links, overlays, alerts, saved views, virtual folders, plus
  fractional sort keys.
- `validateItem`:
  - the status × type matrix (N4)
  - rejects zero-duration items and invalid shapes
  - warnings for `deadline-interval` and `fixed-offset-zone` (N5, N6)

### Done: milestone 3, recurrence (`ed66bba`, `060687a`, `67db8a2`)

- **`rrule.ts`**: RFC 5545 RRULE parser and canonical serializer.
  - Validates the cross-part rules (e.g. no BYMONTHDAY with WEEKLY, ordinal ranges).
  - HOURLY/MINUTELY only behind a flag.
  - The round trip is property-tested.
- **`engine.ts`**: the expansion engine.
  - Steps through periods with civil math.
  - Supports every BY* part, WKST, BYSETPOS and RFC 7529 **SKIP** (omit/backward/forward).
  - Has an iteration cap with a `truncated` flag.
- **`expand.ts`**:
  - `expand(series, exceptions, window)`, `nextOccurrences`, `isOccurrenceOf`
  - interval series (`every 34h`, exact gaps across DST)
  - RDATEs
  - cancelled occurrences still count toward COUNT
  - overrides placed by their **new** time; orphaned overrides ignored
- **Semantics decided:** N10–N15. DTSTART is always the first occurrence; BYDAY is a union;
  UNTIL forms are handled leniently; occurrences keep the exact length of the series.
- **Golden suite**: `tools/golden/generate.py` (python-dateutil 4.0.0 + zoneinfo, tzdata
  2026f) produced **356 cases / 3 650 expected occurrences** across NY, London, Kolkata, Lord
  Howe, Apia and UTC, committed as `packages/core/test/golden/recurrence.json`. The engine
  matches every one.
- **Property tests**:
  - output is sorted, duplicate-free and inside the window
  - `expand[a,c) = expand[a,b) ∪ expand[b,c)`
  - wall-clock stability across DST
- **Performance**: `pnpm bench` (N16). Medians on the built package:

  | Benchmark                    | Budget | Measured     |
  | ---------------------------- | ------ | ------------ |
  | Daily series, 1 year         | 2 ms   | **0.14 ms**  |
  | 5 000 series, 1-month window | 50 ms  | **37–40 ms** |

- Core: **618 tests**, coverage 100% statements/lines/functions and 99.66% branches. The only
  gaps are typed-array fallbacks in `zone-rules.ts` that `noUncheckedIndexedAccess` forces.

### Errors hit and how they were fixed (02)

| Problem                                                                                                                         | Fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generic `newId<T>` tripped `no-unnecessary-type-parameters`                                                                     | One typed helper per id (`newItemId(gen)` …).                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `?? 0` fallbacks left uncovered branches in the UUID code                                                                       | Read bytes through a DataView `byteAt` helper instead.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A metadata record keyed by a union made `core` a required key                                                                   | String keys plus a namespace refine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Sort keys like `a0` rejected                                                                                                    | Fixed the regex (`/^[A-Za-z][0-9A-Za-z]+$/`).                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Renaming zod's deprecated `message` to `error` everywhere broke `ctx.addIssue` messages (they became "Invalid input")           | `error` in refine/custom options, `message` kept inside `addIssue`; a test asserts the readable messages.                                                                                                                                                                                                                                                                                                                                                                                           |
| 4 of 357 golden cases failed at first (London/Apia DST edges)                                                                   | (1) A DST gap can map two local times onto **one instant**: duplicates are dropped, keeping the first. (2) A DTSTART inside a gap is stored already shifted, so the generator now mirrors that (N11).                                                                                                                                                                                                                                                                                               |
| Coverage fell below 95% after recurrence                                                                                        | Removed dead defensive code (e.g. `?? 0` after filters, an unreachable `done` check). Added tests for every real path (BYSETPOS beyond the period, UNTIL ending empty periods, sub-daily filters, overrides moved in or out, date-series overrides).                                                                                                                                                                                                                                                |
| Branch tests silently skipped their target paths                                                                                | With `COUNT`, `seek` is a no-op, so every occurrence was "seen". Switched those tests to UNTIL or infinite rules.                                                                                                                                                                                                                                                                                                                                                                                   |
| **Benchmarks failed badly:** 7 ms for a daily year (budget 2), the 5 000-series month timed out after 120 s                     | Profiled with `--cpu-prof`, then fixed in steps:<br>• instants formatted/parsed with civil math instead of Temporal<br>• a memo of zone offset intervals<br>• no string re-parsing in the sort comparator<br>• month scans test only the listed days<br>• weekly days placed directly<br>• rule texts cached<br>• no Map lookup when there are no exceptions<br>• `seek` stops stepping back an extra period<br>• the engine became a class (no closures per series)<br>Result: 0.14 ms and ~38 ms. |
| vitest 5 removed the global `bench()`                                                                                           | Use the `bench` test-context fixture; files must match `benchmark.include` and run via `vitest bench`.                                                                                                                                                                                                                                                                                                                                                                                              |
| Same code measured 35–80 ms run-to-run **inside the vitest worker** (V8 pretenuring/GC there), so a threshold on it would flake | The gate is `bench/budgets.mjs`: median on the built `dist` in a fresh Node process. vitest bench is kept for reports (N16, PROPOSED).                                                                                                                                                                                                                                                                                                                                                              |
| Benchmarking the TS source under vitest was ~3× slower than the bundle (module transform overhead)                              | Benchmarks import `@chrono/core` resolved to `dist`, which is what ships.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| depcruise flagged `vitest.bench.config.ts`; widening the regex hit its "unsafe regex" guard                                     | Excluded `bench/` and named `vitest.bench.config` explicitly.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Python edits on Windows: cp1252 decoding of UTF-8 files (`§`) and CRLF writes                                                   | Always `encoding='utf-8', newline='\n'`; git normalizes LF.                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### Still to do in 02

- **Milestone 3 remainder:**
  - hand-check 30 golden cases (prompt requirement)
  - `describeRecurrence`
  - `planRecurringEdit` (this / following / all; needs the op types from milestone 9)
  - RRULE validation inside `validateItem`
- **Milestones 4–11:**
  - 4 alerts (`computeFireTimes`, dedupe)
  - 5 tree (`keyBetween`, `isValidSortKey`)
  - 6 access control (`compileAccess` < 20 ms for 5k dirs/10k grants, `@security` property
    tests)
  - 7 query language (parse < 1 ms)
  - 8 state & availability (`temporalState`, `busyIntervals`)
  - 9 operations / merge / dedupe
  - 10 interop (ICS, CSV, native JSON, import plan, Windows zone names)
  - 11 public API review + `docs/core.md`
- Insights module (prompt 09 §9).
- Final report on the `rrule-temporal` choice (not benchmarked, N10) and on ical.js.

---

## How to verify everything

```sh
pnpm install
pnpm run ci              # typecheck + lint + test + build, boundaries, browser bundle, @security
pnpm check:published     # published packages install and type-check standalone
pnpm bench               # builds, reports vitest bench, enforces the budgets
python tools/golden/generate.py   # regenerate the golden recurrence suite (needs requirements.txt)
```
