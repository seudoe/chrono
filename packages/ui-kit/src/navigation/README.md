# Tabs and breadcrumbs

Prompt 03 §4. Pickers (command palette, quick pick) live in `../pick`; the explorer tree is in
`../tree`.

## Tabs

APG tabs on React Aria `Tabs`. The tab list is one Tab stop: arrows (and Home/End) move
between tabs, skipping disabled ones, and Tab moves on to the panel. `SidebarTabs` (the
secondary side bar, decision H1) is a thin wrapper.

- **Activation:**
  - `automatic` (the default) selects as arrows move, for panels that appear at once.
  - `manual` only moves focus; Enter or Space selects. Use it for panels that load (UI guide
    §17).
- **Orientation:** horizontal or vertical. A vertical list uses ↑/↓.
- **Selected tab:** shown with an underline, or a side bar when vertical: a shape, not only a
  colour. Forced colours use system colours.
- **Badges:** a count shows as a pill. Screen readers hear it with the name ("Problems, 3
  items"), not as a bare number.
- **Overflow:** the list scrolls horizontally when tabs don't fit.

Use tabs only for panels that share one context. Separate destinations are links, and choosing
one value (Day/Week/Month) is a segmented radio group (UI guide §17).

## Breadcrumbs

The path of the selected item: a `navigation` landmark around an ordered list (React Aria
`Breadcrumbs`).

- **Segments:** each directory is a link. The last segment, the current entry, is plain text
  with `aria-current="page"`, not a disabled link.
- **Long paths:** they keep the first segment and the last `maxVisible − 2`, and fold the
  middle into a "N more folders" menu button. That button is reachable by keyboard and its
  items behave like the links (`foldCrumbs`).
- **Separators:** decorative chevrons, mirrored in right-to-left layouts.

## Anatomy

A title bar region with a list of tabs or items. Each item is an optional icon, a label and an optional count.

## States

- `data-selected`: the current item.
- `data-hovered`, `data-focus-visible`: React Aria interaction states.
- `data-disabled`: the item is disabled.
- `data-orientation="vertical"`: the list is vertical (arrow keys switch to Up and Down).

## Tokens

The border, divider, focus, font, font-weight, on-colour, radius, space, text and title-bar token families.
