# Menus

| Component        | Purpose                                               | Anatomy                                                                                                          | Keyboard                                                                                                      | Accessibility notes                                                                                                                                                                                                                                                                             |
| ---------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MenuButton`     | An icon button that opens a menu ("More actions").    | IconButton (tooltip = name), popover menu                                                                        | Enter/Space/↓ open; focus moves into the menu; Esc closes and returns focus                                   | The menu is named by the button's label.                                                                                                                                                                                                                                                        |
| `MenuList`       | The APG menu itself, built from data (`MenuEntry[]`). | items (check column, icon, label, shortcut, submenu chevron, disabled reason), separators, sections with headers | ↑/↓, Home/End, type-ahead; → opens a submenu, ← / Esc close it; Enter/Space activate                          | Checkable sections render `menuitemcheckbox` / `menuitemradio` with a check mark. **Disabled with a reason**: the reason is visible text under the label and the item's description (not a tooltip, which a disabled item can't show). Shortcut hints use `KeyboardShortcut` (spoken as words). |
| `useContextMenu` | Context menu for any element.                         | invisible anchor at the pointer, popover menu                                                                    | Right-click, **Shift+F10**, the context-menu key; first item gets focus; focus returns to the target on close | Keyboard-opened menus anchor to the element, not to (0, 0).                                                                                                                                                                                                                                     |

Menu entries are data so that extension-contributed menus (prompt 05) can be rendered by the
same code after validation.

## States

- `data-open`: the menu or its trigger is open.
- `data-focused`, `data-focus-visible`: the item is focused (for keyboard users, visible).
- `data-disabled`: the item is disabled and skipped by arrow keys.

Delete on a removable item fires its remove action.

## Tokens

The divider, focus, font, radius, row, selection, space, surface and text token families.
