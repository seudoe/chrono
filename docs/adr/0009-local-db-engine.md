# ADR 0009: Local database engine

Status: Accepted (spike S-DB, prompt 04 §4.1)

## Decision

The desktop data service uses **libSQL** (the `libsql` native binding, pinned in the catalog) through
**Drizzle**, in a `utilityProcess`. `better-sqlite3` stays the documented fallback and is not needed.

## Spike results

Run with `ELECTRON_RUN_AS_NODE=1 electron apps/desktop/scripts/spike-sdb.cjs` (Electron 45.6.2, Node 24.23, ABI 150, Windows 11):

| Check                                                                   | Result               |
| ----------------------------------------------------------------------- | -------------------- |
| Binding loads in Electron's Node without `electron-rebuild`             | yes (prebuilt N-API) |
| SQLite version                                                          | 3.45.1               |
| FTS5 (external-content table + trigger sync, `snippet()`, prefix match) | works                |
| JSON functions (`json_extract`, `json_valid`)                           | work                 |
| `VACUUM INTO` (consistent snapshot while in WAL mode)                   | works                |
| WAL (`journal_mode=WAL`, `-wal` file created), `foreign_keys=ON`        | work                 |
| `BEGIN IMMEDIATE` / `COMMIT`                                            | work                 |
| `PRAGMA quick_check`                                                    | `ok`                 |
| Insert 50 000 rows into an FTS-indexed table in one transaction         | 3.9 s                |
| FTS5 prefix query over 50 000 rows (`LIMIT 50`)                         | 0.7 ms               |

macOS and Linux were not run in this environment; the CI matrix (prompt 04 §14) repeats the spike there. The
binding ships N-API prebuilds for both.

## Notes

- `pragma()` in `libsql` returns row objects, not scalars like `better-sqlite3` with `{ simple: true }`. The data layer wraps it.
- Only the data service opens the database. Main and renderer never do.
- Snapshots use `VACUUM INTO`; the live `-wal`/`-shm` files are never copied.
