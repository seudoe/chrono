# Calendar components

Prompt 03 §5. Every view takes **already-expanded occurrences** as `CalendarEntry` values
(build them with `toCalendarEntry(item | occurrence, viewerZone, extras)`) plus viewer settings
from `CalendarProvider` (zone, week start, hour cycle, working hours, snap step). Views never
compute recurrence or zone rules; they use `@chrono/core` time helpers and `Intl` with the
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
