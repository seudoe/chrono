/**
 * "Start fresh" (decision N149): the first time a server with the old single account table starts
 * on the new version, its accounts, calendars and store are moved into `old-<date>/`, not deleted.
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const OLD = [
  'auth.db',
  'auth.db-wal',
  'auth.db-shm',
  'auth.db-journal',
  'synqroy-server.db',
  'synqroy-server.db-wal',
  'synqroy-server.db-shm',
  'packages',
  'files',
];

/** The folder the old data went to, or undefined when there was nothing old to move. */
export function retireOldData(dataDir: string, now: number): string | undefined {
  if (!existsSync(join(dataDir, 'auth.db')) || existsSync(join(dataDir, 'auth-user.db'))) {
    return undefined;
  }
  const day = new Date(now).toISOString().slice(0, 10);
  let target = join(dataDir, `old-${day}`);
  for (let n = 2; existsSync(target); n++) target = join(dataDir, `old-${day}-${String(n)}`);
  mkdirSync(target);
  for (const name of OLD) {
    if (existsSync(join(dataDir, name))) renameSync(join(dataDir, name), join(target, name));
  }
  return target;
}
