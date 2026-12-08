# Editors

Prompt 03 §6. Form controls for an item's fields. All of them are controlled: the value comes
in as a prop and edits go out through `onChange`. Nothing here writes to storage.

| Component                                                                    | Purpose                                                                                   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `TemporalEditor`                                                             | moment / interval / period; wall-clock times in their zone; DST gaps moved and explained  |
| `DateInput`, `TimeInput`, `ZonePicker`                                       | locale-ordered date segments with a calendar popover; time entry; IANA zone with offset   |
| `RecurrenceEditor`                                                           | presets, a custom form with a live summary, a raw RRULE fallback, next-occurrence preview |
| `RecurrenceScopeDialog`                                                      | This / This and following / All for a recurring edit; only returns the scope (N30)        |
| `AlertsEditor`                                                               | relative or absolute alerts, persistent toggle; policy and extension alerts are read-only |
| `DirectoryPicker`                                                            | flat filterable path list (N32); exposure `warnings` come from the caller (N31)           |
| `JsonSchemaForm`                                                             | an extension's settings form from a JSON Schema subset; errors after first blur (N33)     |
| `StatusPicker`, `SemanticTypePicker`, `AvailabilityPicker`, `PriorityPicker` | enum pickers with translated labels                                                       |

The `*-model.ts` files hold the pure logic (parsing, validation, summaries) and are tested
without rendering.

## Accessibility

- Every control has a visible label. Errors are linked to their field and announced.
- Date segments can be typed or changed with the arrow keys.
- Exposure warnings and DST adjustments are `role="status"` text, so screen readers announce them.

## Anatomy

A bordered field: the editable region, a placeholder shown while it is empty, and rows of selection or suggestion items below it.

## States

- `data-focused`: the editor has focus.
- `data-placeholder`: the editor is empty and showing its placeholder.

End moves the caret to the end of the line, the same as a native field.

## Tokens

The border, divider, font, font-ui, radius, row, selection, space and text token families.
