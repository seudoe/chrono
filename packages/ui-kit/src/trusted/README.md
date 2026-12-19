# Trusted (extension security UI)

Prompt 03 §24. These components are drawn by the host, never by an extension, so an extension
can't spoof them. Every string an extension supplies (its name, the reason it gives, capability
labels) is rendered as plain text. Nothing is ever passed to `dangerouslySetInnerHTML`.

The types in `model.ts` belong to the ui-kit (decision log N34). `@synqroy/core` has no ACL model
yet, so the app maps its resolver's output onto them.

| Component                 | Purpose                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `IdentityBlock`           | icon, name, id (monospace), version and source badge (development / file / marketplace)                   |
| `InstallConsentDialog`    | capabilities, data sent outside Synqroy, platforms, short hash (full hash in a tooltip), unsigned warning |
| `PermissionRequestDialog` | the extension's quoted reason, a directory checkbox list (N35), access level and duration                 |
| `EscalationDialog`        | on an update, capabilities grouped as New / No longer needed / Already allowed                            |
| `AccessTraceView`         | why access was allowed or denied (`formatTrace` gives one line per resolution step)                       |
| `ExtensionViewFrame`      | "Provided by …" header around an extension view; menu: reload, report, devtools (dev mode only)           |

## Accessibility

- Dialogs are React Aria `Modal`s: focus is trapped and Escape cancels. Cancel / Deny / Keep is
  the safe default.
- The unsigned warning and the "choose at least one directory" message use `role="status"`.
  **Allow** stays disabled until at least one directory is chosen.
- Every diff and trace state is shown with a glyph and a word, so none relies on colour alone.

## Anatomy

A modal with a title, a description of the requested change, a diff list (added and removed lines), the permission rows, and Cancel and Allow actions.

## States

- `data-allowed="true"` / `"false"`: whether the permission is granted.
- `data-diff="added"` / `"removed"`: the kind of diff line.

## Keyboard

Nothing custom. The React Aria Modal traps Tab inside the dialog, and Esc cancels.

## Tokens

The border, control, divider, font, font-ui, radius, space, surface, text and warning token families.
