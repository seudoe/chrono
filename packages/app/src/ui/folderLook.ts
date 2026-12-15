/** The colour a directory gives its items, and how their status changes it. */
import type { Directory, Status } from '@kalends/core';
import type { ItemColorId } from '@kalends/ui-kit';
import { fallbackColor, nearestColorId } from './time.js';

export type ShadeGroup = 'open' | 'done' | 'dropped';
export type Strength = 'full' | 'pale' | 'faint';

export interface FolderLook {
  readonly color: ItemColorId;
  readonly shades: Directory['shades'];
}

export const groupOf = (status: Status): ShadeGroup =>
  status === 'completed'
    ? 'done'
    : status === 'cancelled' || status === 'missed'
      ? 'dropped'
      : 'open';

/** What a status looks like until the person changes it. */
export const automaticStrength = (status: Status): Strength =>
  status === 'completed' ? 'pale' : status === 'cancelled' ? 'faint' : 'full';

/**
 * A directory's own colour and shades, or those of the nearest one above it that has any. With
 * none anywhere, the top directory of the chain gives its automatic colour to all below it.
 */
export function folderLook(
  directories: ReadonlyMap<string, Directory>,
  id: string | null,
): FolderLook {
  let at = id === null ? undefined : directories.get(id);
  let top = id ?? 'inbox';
  for (let guard = 0; at !== undefined && guard < 64; guard++) {
    top = at.id;
    if (at.color !== undefined || at.shades !== undefined) {
      return { color: nearestColorId(at.color) ?? fallbackColor(at.id), shades: at.shades };
    }
    at = at.parentId === null ? undefined : directories.get(at.parentId);
  }
  return { color: fallbackColor(top), shades: undefined };
}

export interface ItemLook {
  readonly color: ItemColorId;
  readonly shade?: 'pale' | 'faint';
  readonly missed?: true;
}

/** An item's own colour comes first, then what its directory says for its status. */
export function itemLook(look: FolderLook, status: Status, own?: string): ItemLook {
  const changed = look.shades?.[groupOf(status)];
  const strength = changed?.strength ?? automaticStrength(status);
  return {
    color: nearestColorId(own) ?? nearestColorId(changed?.color) ?? look.color,
    ...(strength === 'full' ? {} : { shade: strength }),
    ...(status === 'missed' ? { missed: true as const } : {}),
  };
}
