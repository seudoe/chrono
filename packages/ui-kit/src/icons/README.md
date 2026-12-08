# Icons

`Icon` is the one icon component in the kit.

## Names

`IconName` is the union of `UI_ICONS` (Lucide, ISC licence) and `DOMAIN_GLYPHS`. Domain glyphs cover the semantic type, the temporal shape, availability and priority.

Helpers: `typeGlyph`, `availabilityGlyph` and `priorityGlyph`. `priorityGlyph` returns `undefined` for priority 0.

## Sizes

`xs`, `sm`, `md`, `lg` and `xl`. Sizes are set in rem, so icons follow the zoom level.

## Accessibility

- With no `label`, the icon is decorative and gets `aria-hidden`.
- With a `label`, the icon gets `role="img"` and an `aria-label`.
- Icons are always `focusable={false}`.

## Tokens

`--icon-size` (set from `size`). The colour is `currentColor`.

## Stories

`Icons.stories.tsx` shows every glyph.
