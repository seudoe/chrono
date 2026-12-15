/** The server's tables, written once for SQLite; a Postgres server gets them translated. */
/** Every user-owned table starts with `user_id`; queries go through `forUser` (decision K4). */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS auth_flows (
  id TEXT PRIMARY KEY, challenge TEXT NOT NULL, state TEXT NOT NULL, redirect_uri TEXT NOT NULL,
  device_name TEXT NOT NULL, platform TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_codes (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, challenge TEXT NOT NULL, redirect_uri TEXT NOT NULL,
  device_name TEXT NOT NULL, platform TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  user_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL,
  refresh_hash TEXT, refresh_expires_at INTEGER NOT NULL,
  revoked_at INTEGER, wipe INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS devices_refresh ON devices(refresh_hash);
CREATE TABLE IF NOT EXISTS refresh_used (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_state (
  user_id TEXT PRIMARY KEY, seq INTEGER NOT NULL DEFAULT 0, pruned_seq INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sync_entities (
  user_id TEXT NOT NULL, type TEXT NOT NULL, key TEXT NOT NULL, json TEXT, seq INTEGER NOT NULL,
  directory_id TEXT, ext_id TEXT, external_id TEXT, changed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, type, key)
);
CREATE INDEX IF NOT EXISTS sync_entities_seq ON sync_entities(user_id, seq);
CREATE INDEX IF NOT EXISTS sync_entities_external ON sync_entities(user_id, ext_id, external_id);
CREATE INDEX IF NOT EXISTS sync_entities_dir ON sync_entities(user_id, type, directory_id);
CREATE TABLE IF NOT EXISTS sync_ops (
  user_id TEXT NOT NULL, op_id TEXT NOT NULL, status TEXT NOT NULL, code TEXT, message TEXT,
  at INTEGER NOT NULL, PRIMARY KEY (user_id, op_id)
);
CREATE TABLE IF NOT EXISTS sync_aliases (
  user_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, PRIMARY KEY (user_id, from_id)
);
CREATE TABLE IF NOT EXISTS conflicts (
  user_id TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, key TEXT NOT NULL,
  field TEXT NOT NULL, kept TEXT NOT NULL, lost TEXT NOT NULL, device_id TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS installations (
  user_id TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS job_leases (
  user_id TEXT NOT NULL, installation_id TEXT NOT NULL, job_id TEXT NOT NULL,
  device_id TEXT NOT NULL, expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, installation_id, job_id)
);
CREATE TABLE IF NOT EXISTS files (
  user_id TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY (user_id, sha256)
);
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id TEXT NOT NULL, day TEXT NOT NULL, bucket TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, bucket)
);
CREATE TABLE IF NOT EXISTS market_publishers (
  name TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS market_extensions (
  id TEXT PRIMARY KEY, publisher TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS market_versions (
  ext_id TEXT NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL, sha256 TEXT NOT NULL,
  size INTEGER NOT NULL, manifest TEXT NOT NULL, readme TEXT NOT NULL, changelog TEXT NOT NULL,
  signature TEXT, reason TEXT, uploaded_at INTEGER NOT NULL, PRIMARY KEY (ext_id, version)
);
CREATE TABLE IF NOT EXISTS market_installs (
  ext_id TEXT NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (ext_id, user_id)
);
CREATE TABLE IF NOT EXISTS market_reviews (
  ext_id TEXT NOT NULL, user_id TEXT NOT NULL, author TEXT NOT NULL, stars INTEGER NOT NULL,
  text TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (ext_id, user_id)
);
CREATE TABLE IF NOT EXISTS market_tokens (
  user_id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
DROP TABLE IF EXISTS market_sessions;
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL,
  action TEXT NOT NULL, target TEXT, reason TEXT
);
CREATE TABLE IF NOT EXISTS dev_sessions (
  hash TEXT PRIMARY KEY, dev_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_sessions (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dev_bans (
  dev_id TEXT PRIMARY KEY, reason TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_layout (
  user_id TEXT PRIMARY KEY, json TEXT NOT NULL, rev INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assistant_threads (
  user_id TEXT NOT NULL, id TEXT NOT NULL, changed_at INTEGER NOT NULL, json TEXT,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS ai_turns (
  user_id TEXT NOT NULL, turn_id TEXT NOT NULL, calls INTEGER NOT NULL, started_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, turn_id)
);
`;
