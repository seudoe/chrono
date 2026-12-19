# Calendar components

Prompt 03 §5. Every view takes **already-expanded occurrences** as `CalendarEntry` values
(build them with `toCalendarEntry(item | occurrence, viewerZone, extras)`) plus viewer settings
from `CalendarProvider` (zone, week start, hour cycle, working hours, snap step). Views never
compute recurrence or zone rules; they use `@synqroy/core` time helpers and `Intl` with the
viewer's zone.

## Layout (`layout/`, pure)

- `layoutTimedEvents(entries, day, zone, { maxColumns, minMinutes })`: one day column.
  - Midnight-spanning entries become per-day segments with `continuesBefore/After`.
  - Positions are wall-clock minutes in the viewer zone (`dayFrame`), so 10:00 sits at 10:00
    on 23- and 25-hour DST days too; other zones' entries are placed by their instants.
  - Overlaps form clusters; each entry takes the first free column (earlier, then longer
    first) and then expands right over columns free for its whole span (Google style).
  - Clusters wider than `maxColumns` (readable width) keep `maxColumns − 1` columns and fold
    the rest into one `overflow` chip ("+N more" that opens a list).
  - Moments and very short entries take at least `minMinutes` (≥ 24 px targets).
  - Budget: 500 occurrences < 4 ms median (perf story `LayoutBudget`).
- `layoutAllDayLane(entries, rangeStart, days, { maxRows })`: row packing for calendar periods
  and multi-day entries, clipped to the range with continuation flags; rows beyond `maxRows`
  are listed per day in `hidden` for "+N more".

## Entries

| Component    | Where                     | Anatomy                                                                      |
| ------------ | ------------------------- | ---------------------------------------------------------------------------- |
| `EventBlock` | time grid                 | title, key time, state glyphs, continuation arrows; sizes tiny/short/regular |
| `EventChip`  | month cells, all-day lane | all-day: filled bar with continuation; timed: dot + start time + title       |
| `EventRow`   | schedule                  | time, colour bar, title, directory, glyphs; past rows dimmed                 |

All three are buttons named from their content: the visible title and time plus visually
hidden details, e.g. "Technical interview, 4:00 – 5:00 pm, Career / Internships, High
priority, Tentative".

### States and cues (never colour alone)

| State                | Cue                                                                             |
| -------------------- | ------------------------------------------------------------------------------- |
| tentative            | dashed edge (blocks, bars), hollow dot (chips), striped bar (rows), "Tentative" |
| cancelled            | struck-through title, "Cancelled"                                               |
| completed            | check glyph, "Completed"                                                        |
| overdue              | warning glyph, "Overdue"                                                        |
| priority 3–4         | `!` / `!!` glyph, "High/Critical priority"                                      |
| recurring            | repeat glyph, "Repeats"                                                         |
| sync / save          | sync and alert glyphs, "Waiting to sync", "Not saved"                           |
| extension, read-only | puzzle and lock glyphs, "Managed by …", "Read-only"                             |
| private busy block   | hatched, "Busy" only: no title, directory or states                             |

Item colours come from the 16-colour palette tokens (`--item-<colour>-fill/border/text/dot`);
forced-colours mode draws outlines with system colours.

## Views

All views read viewer settings from `CalendarProvider`, take expanded entries and a `label`
(use `rangeTitle`), and accept a fixed `now` for tests (otherwise one shared minute clock).

| View              | Semantics and keyboard                                                                                                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TimeGrid`        | `role="grid"`, day columns × hour rows, all-day lane. ↑/↓ walk slots and the items in them, ←/→ days, Home/End, Ctrl+Home/End, PageUp/Down. Enter creates on a slot, opens an item. On an item: `M` move editor, Alt+↑/↓ shift by the snap step, Alt+Shift+↑/↓ resize, Alt+←/→ by a day. |
| `MonthGrid`       | APG date grid: arrows, Home/End, PageUp/Down (month), Shift+PageUp/Down (year), `onNavigate` past the shown weeks. Enter goes into a day's items (↑/↓, Esc back) or creates on an empty day. "+N more" lists every folded item.                                                          |
| `ScheduleList`    | Day headings (`h3`, today `aria-current`), entries as buttons, ↑/↓/Home/End/PageUp/Down. Virtualised, sticky headings, `onReachStart/End` for loading more; prepending keeps the reading position. Empty-day rows with a loading note.                                                   |
| `MiniCalendar`    | APG date grid; dots for days with items (counts are spoken); the main view's range tinted; arrows past the edge page the month.                                                                                                                                                          |
| `YearView`        | Twelve `MiniMonth` grids, one roving focus; heat markers grow and gain a ring with the count (and the count is spoken). Enter or click opens the day.                                                                                                                                    |
| `CalendarToolbar` | Today, previous/next by the view's unit, range title as a polite live region, view switcher, N-day stepper, saved-view and search slots, Create.                                                                                                                                         |

### Drags (time grid)

Pointer drags on empty space create, on a block move, on its bottom edge resize. They snap to
`snapMinutes`, show the proposed time beside a dashed preview and in a live region, and Esc
cancels. Read-only items and `canDrop` refusals show and speak the reason. Drag state lives in a
small external store read only by the preview, so the grid does not re-render while dragging.
Every drag has a keyboard equivalent (above) and the app's details editor as the single-pointer
alternative.

### Budgets

- `layoutTimedEvents`, 500 occurrences: < 4 ms median (`Entries` → `LayoutBudget`).
- Month with 3 000 entries: < 100 ms median render (`MonthGrid` → `ThreeThousandChips`;
  ~40 ms measured). "+N more" stays a plain button until opened, and entry times are cached
  per entry object.

## MoreEntries

The "+N more" button (UI guide §25.2). It opens a popover listing the entries folded out of a cell as schedule rows, and each row can be opened (acceptance scenario 4). It stays a plain button until it is opened, and the popover is mounted only for the open one, because a month can show 42 of them.
