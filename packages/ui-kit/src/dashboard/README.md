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

## Anatomy

- **CounterStrip**: a row of counter buttons (label + count). The active counter carries `aria-current="step"`.
- **TrackerCard**: a header (title, status pill), a body (progress, next step) and footer actions.

## States

| Attribute                            | Meaning                                                              |
| ------------------------------------ | -------------------------------------------------------------------- |
| `aria-current="step"`                | the counter whose filter is applied                                  |
| `data-alert`                         | a counter needs attention (warning/danger tint)                      |
| `data-condensed`                     | compact rendering in narrow panels                                   |
| `data-status`                        | `awaiting_update`, `in_progress`, `completed`, `missed`, `cancelled` |
| `data-hovered`, `data-focus-visible` | React Aria interaction states                                        |

## Keyboard

Only buttons are interactive, so React Aria defaults apply: Tab moves between them; Enter and Space activate.

## Tokens

`--accent`, `--control-border`, `--control-height`, `--danger`, `--warning`, `--success`, `--focus`, `--focus-offset`, `--focus-width`, `--font-caption`, `--font-label`, `--font-title`, `--font-ui`, `--radius-control`, `--radius-panel`, `--radius-pill`, `--space-1`…`--space-4`, `--surface`, `--surface-hover`, `--text`, `--text-muted`.
