# Tree (the explorer)

The most important non-calendar component (prompt 03 §4): directories and items ("events as
files"). Presentational: data, expansion, selection and visibility are controlled props; the
pure helpers in `model.ts` (`flattenTree`, `visibilityStates`, `toggleVisibility`, …) are
exported for the app and for tests.

**Built without React Aria.** React Aria's `Tree` virtualises only through its own
`Virtualizer`, and the prompt requires `@tanstack/react-virtual`. The tree implements the APG
tree view pattern itself.

## Anatomy

indent · twisty · visibility box (directories) · glyph (folder in the directory's colour, or the
item's type glyph) · name (or the rename field) · cues · hover actions

## States and cues

| State                                                                     | Cue besides colour                                                                     |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| selected                                                                  | stronger surface plus an inset start bar; inactive surface when the tree isn't focused |
| focused                                                                   | separate focus ring                                                                    |
| visibility                                                                | tri-state box; `aria-checked` true / false / mixed                                     |
| drop target                                                               | dashed outline and tint                                                                |
| type                                                                      | type glyph, named ("Deadline")                                                         |
| priority 3–4                                                              | `!` / `!!` glyph, "High priority" / "Critical priority"                                |
| tentative · completed · cancelled · overdue · waiting to sync · not saved | glyph and words; cancelled is struck through; completed is muted (still ≥ 4.5:1)       |
| managed by an extension · read-only                                       | puzzle and lock glyphs, "Managed by GitHub", "Read-only"                               |
| count                                                                     | number badge, read as "4 items"                                                        |

## Keyboard (one Tab stop, roving tabindex)

| Key                 | Action                                                                 |
| ------------------- | ---------------------------------------------------------------------- |
| ↑ / ↓, Home / End   | move and select                                                        |
| Shift + those       | extend the selection from the anchor                                   |
| Ctrl/⌘ + those      | move focus only; Ctrl/⌘+Space toggles the focused row                  |
| Ctrl/⌘+A            | select all visible rows                                                |
| →                   | expand; on an open directory, go to its first child                    |
| ←                   | collapse; on a closed row, go to the parent                            |
| `*`                 | expand all sibling directories                                         |
| letters             | type-ahead (case- and accent-insensitive; repeat a letter to cycle)    |
| Space               | toggle the directory's visibility (G-Q9); on an item, toggle selection |
| Enter               | `onAction` (open)                                                      |
| F2                  | rename inline; Enter keeps, Esc cancels, refused names show the reason |
| Shift+F10, menu key | context menu for the selection (put "Move to…" here)                   |

Pointer: click selects, Ctrl/⌘-click toggles, Shift-click selects a range, double-click opens,
the twisty and the box are pointer shortcuts for ←/→ and Space. Hover actions are pointer
shortcuts only; `rowActions` must also appear in `contextMenu`.

## Drag and drop

Rows drag onto a directory, or onto an item (meaning its directory). A collapsed directory
opens after hovering 700 ms, and the list scrolls near its edges. Moves into a read-only
directory or into the moved directory itself are refused, plus anything `canDrop` refuses.
**Keyboard and single-pointer alternative:** a "Move to…" entry in `contextMenu` that opens a
`QuickPick` of directories (UI-guide §23).

## Accessibility notes

- Visibility is exposed as `aria-checked` on the `treeitem` (an ARIA-supported state of
  treeitem), so it is announced with the row. Space toggles it. The visual box is a pointer
  target, not a second Tab stop; see decision N26 for why this deviates from "a separate focus
  stop".
- `aria-level`, `aria-setsize`, `aria-posinset` are set on every row, because virtualised rows
  are not all in the DOM. The focused row is always kept mounted, so focus never drops to `<body>`.

## Performance

`flattenTree` on 10 000 rows: < 50 ms (unit test). Scrolling a page per frame through 10 000
rows: median 15 ms, p95 17.5 ms per frame in Chromium. Rows are memoised, so scrolling renders
only rows entering the window. No long tasks (story test with a `longtask` observer, run by `pnpm bench`, see N27).

Tokens: `--row-height`, `--selection-bg(-inactive)`, `--selection-text`, `--accent`,
`--focus`, `--drop-target(-border)`, `--surface-hover`, `--text-muted`, state colours.

## TreeRowView

A memoised row: when the tree scrolls, only the rows that enter the window render. Every row gets its handlers through one stable `TreeRowHandlers` ref, so changing a handler does not re-render the rows. `RenameState` is exported for hosts that drive inline rename.
