/** Who is behind a locked or provided item, for the label the calendar shows on it. */
import { isProvided, type Item } from '@kalends/core';
import type { Db } from '@kalends/host/db';
import { providedAtKey } from '@kalends/host/provided';
import type { ItemProvider } from '../ipc/contract.js';

/** Publishers that are us. Only believed for packages the store signed: an id alone is a claim. */
const OFFICIAL = new Set(['kalends', 'usen']);

export function providerOf(db: Db, item: Item): ItemProvider | null {
  const id = item.source.kind === 'extension' ? item.source.extensionId : undefined;
  if (item.locked !== true || id === undefined) return null;
  const row = db.get('SELECT manifest, source FROM installations WHERE id = ?', [id]);
  const manifest =
    row === undefined ? {} : (JSON.parse(String(row.manifest)) as { displayName?: unknown });
  const publisher = id.split('.')[0] ?? id;
  const at = db.get('SELECT value FROM meta WHERE key = ?', [providedAtKey(id)])?.value;
  const provided = isProvided(item);
  return {
    extensionId: id,
    name: typeof manifest.displayName === 'string' ? manifest.displayName : id,
    publisher,
    official: row?.source === 'store' && OFFICIAL.has(publisher),
    provided,
    updatedAt: provided && typeof at === 'string' ? at : null,
  };
}
