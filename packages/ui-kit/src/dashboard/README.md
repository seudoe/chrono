# Dashboard

Prompt 03 §5.3. Two presentational pieces the app's dashboard composes. They take numbers and
items that are already worked out; querying and formatting dates is the app's job.

The types in `model.ts` belong to the ui-kit (decision log N36). Core has no dashboard view model.

| Component      | Purpose                                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CounterStrip` | now / active / upcoming / overdue / today as buttons; `condensed` shows icon and number only; otherwise the visible label is the rest of the accessible name (axe label-content-name-mismatch) |
| `TrackerCard`  | title, status, progress "n of m", stale note, next open item, linked items as a timeline                                                                                                       |

`trackerProgress` leaves cancelled items out of the total. `nextTrackerItem` returns the first
item that is not completed, cancelled or missed.

## Accessibility

- Each counter's accessible name is the full sentence ("3 overdue items"), so condensed mode
  loses nothing for screen readers. Overdue above 0 gets `data-alert`; colour is never the only cue.
- Progress is a `progressbar` whose `aria-valuetext` reads "1 of 3".
- The stale warning is a `role="note"`. The next item carries `aria-current="step"`.
