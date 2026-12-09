import { pathOf, treeOf, type Directory, type IanaZone } from '@chrono/core';
import { toCalendarEntry, type CalendarEntry } from '@chrono/ui-kit';
import type { WindowEntryDto } from '../shared/ipc/index.js';
import { fallbackColor, nearestColorId } from './time.js';

/** Window results → the kit's `CalendarEntry` values (occurrence ids are `series@recurrenceId`). */
export function toEntries(
  entries: readonly WindowEntryDto[],
  directories: readonly Directory[],
  zone: IanaZone,
): CalendarEntry[] {
  const tree = treeOf(directories);
  return entries.map((e) => {
    const dir = e.item.directoryId === null ? undefined : tree.get(e.item.directoryId);
    const entry = toCalendarEntry(e.item, zone, {
      id: e.series === undefined ? e.item.id : `${e.series.seriesId}@${e.series.recurrenceId}`,
      directory:
        e.item.directoryId === null
          ? undefined
          : pathOf(tree, e.item.directoryId).replaceAll('/', ' / '),
      color:
        nearestColorId(e.item.color ?? dir?.color) ?? fallbackColor(e.item.directoryId ?? 'inbox'),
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
