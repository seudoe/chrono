# Overlays

Shared tokens: `--surface-overlay`, `--control-border`, `--radius-overlay`, `--shadow-overlay`,
`--scrim`, `--z-modal`, `--z-popover`, `--motion-fast`.

| Component        | Purpose                                                      | Anatomy                                                                   | Keyboard                                        | Accessibility notes                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Dialog`         | Modal task (rename, settings page). Controlled by the app.   | scrim, panel, header (title + close), body, footer actions                | Tab is trapped inside; Esc closes               | Focus moves in on open and returns to the opener on close. Clicking outside does not close by default (`isDismissable`), so typed input is never lost. Primary action goes last in the footer. |
| `AlertDialog`    | Confirm a consequential action.                              | warning icon, title naming the object, consequence text, Cancel + confirm | Esc cancels; Enter activates the focused button | `role="alertdialog"`. Initial focus is on **Cancel** (APG), so a stray Enter never destroys. The confirm button names the action ("Delete directory").                                         |
| `Popover`        | Non-modal panel with interactive content (filters, pickers). | surface, dialog                                                           | Esc closes, focus returns to the trigger        | Use inside React Aria `DialogTrigger`; `label` names the dialog.                                                                                                                               |
| `PopoverSurface` | Bare popover surface for listboxes and menus.                | surface                                                                   | (the content's)                                 | Sized to the trigger (`--trigger-width`).                                                                                                                                                      |
| `Tooltip`        | Supplementary hint.                                          | bubble with arrow                                                         | shows on focus or hover (600ms), Esc hides      | Never the only place for information (UI-guide §16, §31). It never takes focus.                                                                                                                |

Manual checks: VoiceOver/NVDA read the dialog title on open; overlays stay inside the viewport
at 200% zoom; forced-colors mode shows a visible panel border.

## States

- `data-entering`: set during the enter animation. Reduced motion turns the animation off.
- `data-placement`: `bottom`, `left` or `right` (popover and tooltip). It sets which side the arrow is on.
- `data-tone="warning"`: the warning-toned variant.
