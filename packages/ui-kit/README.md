# @kalends/ui-kit

The design system every Kalends screen is built from (prompt 03): design tokens and themes, app
shell primitives, calendar views, the directory tree, the command palette, form controls and
editors, feedback components and the trusted-UI components the extension host uses.

```tsx
import { KalendsProvider, Button } from '@kalends/ui-kit'; // also loads the global stylesheet

<KalendsProvider theme="system" density="compact" locale="en-GB">
  <Button variant="primary">Create item</Button>
</KalendsProvider>;
```

## Layout

| Folder                                         | What                                                                                                                                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tokens/`                                      | **Source of truth** for design tokens (TypeScript): primitives, semantic roles per theme, item colours, density and type scales, the public `--kalends-*` contract, and the list of rendered contrast pairs. |
| `scripts/`                                     | `build-tokens.ts` (generates CSS, TS constants, the extension theme and `docs/dev/theming.md`), `css-types.ts` (typed CSS Modules), `check-contrast.ts` (WCAG gate).                                         |
| `src/styles/`                                  | Global stylesheet: generated tokens + base layer (focus ring, reduced motion, forced colors).                                                                                                                |
| `src/theme/`                                   | `KalendsProvider` (theme preference, density, locale), the extension theme files.                                                                                                                            |
| `src/i18n/`                                    | `en.json` and the ICU `t()` translator. Every visible string is a key.                                                                                                                                       |
| `src/icons/`                                   | `Icon` (Lucide + domain glyphs).                                                                                                                                                                             |
| `src/shell/`                                   | App shell: `AppShell` regions and landmarks, title bar, activity bar, side bars, status bar, splitters, layout primitives.                                                                                   |
| `src/menus/`                                   | Data-driven menus, menu button and context menus.                                                                                                                                                            |
| `src/forms/`, `src/overlays/`, `src/feedback/` | Standard controls, dialogs and popovers, feedback.                                                                                                                                                           |

Each component folder has a README: purpose, anatomy, states, keyboard, accessibility notes and
tokens.

## Commands

```sh
pnpm tokens          # regenerate tokens and CSS Module typings after editing tokens/ or *.module.css
pnpm check:tokens    # stale generated files or any WCAG contrast failure → exit 1 (part of lint)
pnpm storybook       # http://localhost:6006
pnpm test            # unit tests (jsdom) + every story in Chromium × 4 modes with axe
```

`pnpm test` needs Playwright's Chromium once per machine: `pnpm exec playwright install chromium`.

## Quality gates

- **Contrast:** every rendered foreground/background pair (1 260 across light, dark and their
  more-contrast variants) is measured after alpha compositing against WCAG 2.2 AA.
- **axe:** every story runs in light/dark × compact/comfortable; any violation fails.
- **Interaction tests:** each story's `play` function exercises the keyboard contract of its
  component.
- **Typed CSS Modules:** a misspelt class name is a type error.
