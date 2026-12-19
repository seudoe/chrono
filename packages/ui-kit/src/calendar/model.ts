import {
  addDays,
  dateInZone,
  instantFromEpochMs,
  instantToEpochMs,
  type IanaZone,
  type Item,
  type Occurrence,
  type PlainDate,
  type SemanticType,
} from '@synqroy/core';
import type { ItemColorId } from '../tokens/tokens.generated.js';
import type { TreeItemState } from '../tree/model.js';

export type Shade = 'pale' | 'faint';

/** How much of the colour each shade keeps; the rest is the page behind it. */
export const SHADE_PERCENT: Readonly<Record<Shade, number>> = { pale: 45, faint: 20 };

/**
 * One occurrence as the calendar views draw it. The app builds these from expanded occurrences
 * (`core/recurrence.expand`), usually with `toCalendarEntry`; views never compute recurrence or
 * zone rules themselves.
 */
export interface CalendarEntry extends TreeItemState {
  /** Unique per occurrence (series id + recurrence id for recurring items). */
  readonly id: string;
  readonly title: string;
  readonly type: SemanticType;
  readonly color?: ItemColorId | undefined;
  /** Directory path for the accessible name and rows, e.g. "Career / Internships". */
  readonly directory?: string | undefined;
  /**
   * `timed`: placed by instants (`startMs`/`endMs`; a moment has `endMs === startMs`).
   * `allDay`: a calendar period over dates (`startDate` inclusive, `endDate` exclusive).
   */
  readonly kind: 'timed' | 'allDay';
  readonly startMs: number;
  readonly endMs: number;
  readonly startDate: PlainDate;
  readonly endDate: PlainDate;
  /** A busy block of someone else's private item: shows "Busy" and no details (UI guide §25.8). */
  readonly isPrivate?: boolean | undefined;
  readonly isRecurring?: boolean | undefined;
  /** Drawn weaker than its colour, for something finished or dropped. */
  readonly shade?: Shade | undefined;
  readonly missed?: boolean | undefined;
}

export interface EntryExtras extends TreeItemState {
  readonly id?: string | undefined;
  readonly directory?: string | undefined;
  readonly color?: ItemColorId | undefined;
  readonly isPrivate?: boolean | undefined;
  readonly shade?: Shade | undefined;
  readonly missed?: boolean | undefined;
}

/**
 * Map an item (or one occurrence of a series) onto a `CalendarEntry`. Dates of timed items are
 * taken in `viewerZone`; the item's status and availability give the state cues.
 */
export function toCalendarEntry(
  source: Item | Occurrence,
  viewerZone: IanaZone,
  extras: EntryExtras = {},
): CalendarEntry {
  const item = 'item' in source ? source.item : source;
  const id =
    extras.id ?? ('item' in source ? `${source.seriesId}@${source.recurrenceId}` : item.id);
  const t = item.temporal;
  const base = {
    ...extras,
    id,
    title: item.title,
    type: item.semanticType,
    priority: extras.priority ?? item.priority,
    tentative: extras.tentative ?? item.availability === 'tentative',
    cancelled: extras.cancelled ?? item.status === 'cancelled',
    completed: extras.completed ?? item.status === 'completed',
    isRecurring: 'item' in source,
  };
  if (t.shape === 'calendar_period') {
    return {
      ...base,
      kind: 'allDay',
      startMs: 0,
      endMs: 0,
      startDate: t.startDate,
      endDate: t.endDate,
    };
  }
  const start = t.shape === 'moment' ? t.at : t.start;
  const end = t.shape === 'moment' ? t.at : t.end;
  return { ...base, ...timedRange(instantToEpochMs(start), instantToEpochMs(end), viewerZone) };
}

/**
 * The timed fields of an entry from its instants: the dates it touches in the viewer zone, with
 * an exclusive end date (the day after the last day touched; an end at midnight touches nothing).
 * Use it to rebuild an entry after a move or resize.
 */
export function timedRange(
  startMs: number,
  endMs: number,
  viewerZone: IanaZone,
): Pick<CalendarEntry, 'kind' | 'startMs' | 'endMs' | 'startDate' | 'endDate'> {
  const startDate = dateInZone(instantFromEpochMs(startMs), viewerZone);
  const lastDate = dateInZone(instantFromEpochMs(Math.max(startMs, endMs - 1)), viewerZone);
  return { kind: 'timed', startMs, endMs, startDate, endDate: addDays(lastDate, 1) };
}
