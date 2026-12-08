# Pickers: command palette and quick pick

Prompt 03 §4. Both share `PickSurface`, an APG combobox whose listbox is always shown ("list
autocomplete"). Focus stays in the field. ↑/↓ and PageUp/PageDown move the highlight
(`aria-activedescendant`), Enter acts on it, Esc closes the dialog, and focus returns to
whatever opened it. Hovering highlights a row and clicking acts on it.

**Built without React Aria's Autocomplete + ListBox** (decision N29). They rebuild their whole
collection on every keystroke, which is far too slow for 10 000 commands. Rows are virtualised
with `@tanstack/react-virtual`, and their sizes come from CSS tokens through hidden probes, so
mounting rows never triggers a re-render to measure them.

## CommandPalette

| Input     | Mode                                               |
| --------- | -------------------------------------------------- |
| `>`…      | commands (Ctrl/⌘+Shift+P opens with `>`)           |
| no prefix | go to an item or directory (`searchItems`)         |
| `#`…      | tags (`searchTags`)                                |
| `@`…      | saved views (`searchViews`)                        |
| `?`       | the list of modes; picking one switches the prefix |

- **Commands:** an empty query shows "Recently used" first, then the commands grouped by
  category. Typing ranks them by fuzzy score, with a boost for recent ones. Keybindings appear
  as hints. A disabled command shows its reason as text.
- **Async modes:** a provider gets the query and an `AbortSignal`. Each new query aborts the
  previous request. While a request runs, "Searching…" is shown and the previous results stay
  visible. A failed request shows an error, not "No results".
- **Prefixes:** a prefix only switches mode when that mode has a provider, so "#1 priority"
  stays a plain search otherwise (`parsePaletteInput`).

## QuickPick

The generic picker behind "Move to…" (the keyboard path for drag and drop) and extensions'
`showQuickPick`.

- **Single pick:** Enter picks the highlighted entry and closes.
- **Multiple pick:** Enter toggles the highlighted entry, and the count is announced politely.
  OK or Ctrl/⌘+Enter confirms.

## Matching (`fuzzy.ts`)

- **Matching:** subsequence matching, scored by dynamic programming. Bonuses go to the first
  character, word starts (after separators and at camelCase humps) and consecutive runs, with a
  small penalty per gap. Shorter labels win ties. Diacritics and case are folded.
- **Queries:** whitespace in the query separates words and is never matched or highlighted.
- **Keywords:** keywords (aliases, the category) match with a penalty and produce no
  highlights.
- **Highlights:** matched characters are bold and underlined, never shown by colour alone.
- **`createRanker()`:** a ranker with memory. As the query grows, only the previous matches are
  rescored, and earlier queries' results are kept, so backspace is instant too.

## Accessibility

- Options are named from their content (label, description, second line, shortcut), with
  visually hidden separators. The name therefore contains all visible text (WCAG 2.5.3), and
  screen readers pause between the parts.
- Options carry `aria-posinset`/`aria-setsize` because only a window of rows is mounted. The
  highlighted row is always kept mounted, so `aria-activedescendant` never points at nothing.
- Group headings are visual only (`aria-hidden`). Each run of rows is wrapped in a `group`
  labelled with the heading text.
- Status ("Searching…", "No results", errors) is a polite live region outside the listbox.
- The listbox is also the scroll container. It is the combobox's popup, so it needs no tab stop
  of its own.

## Performance

The `TenThousandCommands` story is tagged `perf` and runs in `pnpm bench`. Typing
"shw ftr 98" over 10 000 commands must produce no long tasks, measured on React's production
build (decision N28).

## Anatomy

A search field above a virtualised list. Rows are grouped under headings, and each row has an icon, a label and optional detail text.

## States

- `data-focused`: the row is the active descendant.
- `data-selected`: the row is picked (multi-select).
- `data-disabled`: the row cannot be chosen.

## Tokens

`--pick-row`, `--pick-heading` and `--pick-detail` (size and colour), plus the shared space, radius, focus and text tokens.

## PickDialog

A modal that sits near the top of the window, where VS Code puts its quick pick. Esc or a click outside closes it, and focus returns to the opener. Unlike `Dialog`, a click outside dismisses it, because a picker holds nothing that could be lost.
