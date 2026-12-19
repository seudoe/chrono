import { pathOf, treeOf, type Directory, type IanaZone } from '@synqroy/core';
import { toCalendarEntry, type CalendarEntry } from '@synqroy/ui-kit';
import type { WindowEntryDto } from '../ipc/index.js';
import { madeBy, type ExtensionLogos } from './extensionLogos.js';
import { folderLook, itemLook } from './folderLook.js';

/** Window results → the kit's `CalendarEntry` values (occurrence ids are `series@recurrenceId`). */
export function toEntries(
  entries: readonly WindowEntryDto[],
  directories: readonly Directory[],
  zone: IanaZone,
  logos: ExtensionLogos = new Map(),
): CalendarEntry[] {
  const tree = treeOf(directories);
  const byId = new Map(directories.map((d) => [String(d.id), d] as const));
  return entries.map((e) => {
    const entry = toCalendarEntry(e.item, zone, {
      id: e.series === undefined ? e.item.id : `${e.series.seriesId}@${e.series.recurrenceId}`,
      directory:
        e.item.directoryId === null
          ? undefined
          : pathOf(tree, e.item.directoryId).replaceAll('/', ' / '),
      ...itemLook(folderLook(byId, e.item.directoryId), e.item.status, e.item.color),
      ...(e.item.locked === true ? { isReadOnly: true } : {}),
      ...madeBy(logos, e.item.source.extensionId),
    });
    return e.series === undefined ? entry : { ...entry, isRecurring: true };
  });
}

/** `seriesId@recurrenceId` → the item to open. */
export function parseEntryId(id: string): { itemId: string; recurrenceId: string | undefined } {
  const at = id.indexOf('@');
  return at < 0
    ? { itemId: id, recurrenceId: undefined }
    : { itemId: id.slice(0, at), recurrenceId: id.slice(at + 1) };
}
