// Spike S-DB: confirm libSQL features under Electron's Node. Run: ELECTRON_RUN_AS_NODE=1 electron scripts/spike-sdb.cjs
const Database = require('libsql');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdb-'));
const out = {
  node: process.versions.node,
  electron: process.versions.electron ?? null,
  abi: process.versions.modules,
};
const db = new Database(path.join(dir, 't.db'));
const t = (name, fn) => {
  try {
    out[name] = fn();
  } catch (e) {
    out[name] = 'FAIL: ' + e.message;
  }
};
t('journal_mode', () => db.pragma('journal_mode = WAL', { simple: true }));
t('foreign_keys', () => {
  db.pragma('foreign_keys = ON');
  return db.pragma('foreign_keys', { simple: true });
});
t('sqlite_version', () => db.prepare('select sqlite_version() v').get().v);
t('fts5', () => {
  db.exec("create virtual table f using fts5(title, body, content='', tokenize='unicode61')");
  db.exec('create table items(id integer primary key, title text, body text)');
  db.exec("create virtual table ifts using fts5(title, body, content='items', content_rowid='id')");
  db.exec(
    'create trigger ai after insert on items begin insert into ifts(rowid,title,body) values (new.id,new.title,new.body); end',
  );
  db.prepare('insert into items(title, body) values (?,?)').run(
    'Dentist appointment',
    'bring forms',
  );
  const r = db
    .prepare("select snippet(ifts,0,'[',']','…',5) s from ifts where ifts match 'dent*'")
    .get();
  return r && r.s;
});
t('json', () =>
  db.prepare("select json_extract('{\"a\":[1,2]}','$.a[1]') v, json_valid('{}') ok").get(),
);
t('vacuum_into', () => {
  const p = path.join(dir, 'snap.db');
  db.exec(`VACUUM INTO '${p.replace(/'/g, "''")}'`);
  return fs.statSync(p).size > 0;
});
t('wal_file', () => fs.existsSync(path.join(dir, 't.db-wal')));
t('begin_immediate', () => {
  db.exec('BEGIN IMMEDIATE');
  db.exec('COMMIT');
  return true;
});
t('quick_check', () => db.pragma('quick_check', { simple: true }));
t('insert_50k_ms', () => {
  const s = Date.now();
  const st = db.prepare('insert into items(title, body) values (?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < 50000; i++) st.run('Item ' + i + ' meeting', 'body ' + (i % 97));
  db.exec('COMMIT');
  return Date.now() - s;
});
t('fts_search_ms', () => {
  const s = process.hrtime.bigint();
  db.prepare("select rowid from ifts where ifts match 'meeting' limit 50").all();
  return Number(process.hrtime.bigint() - s) / 1e6;
});
console.log(JSON.stringify(out, null, 1));
db.close();
try {
  fs.rmSync(dir, { recursive: true, force: true });
} catch {
  /* Windows may hold the WAL briefly */
}
