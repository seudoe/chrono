/** What an extension adds to the app's screens, as plain data. */

export interface ExtensionPromptDto {
  readonly promptId: string;
  readonly extensionId: string;
  readonly extensionName: string;
  readonly kind: 'pick' | 'input' | 'permission' | 'consent' | 'device';
  /** The question; for a permission request, the capability. */
  readonly title: string;
  readonly items: readonly { id: string; label: string; description: string }[];
  /** Initial input; for a permission request, the reason given. */
  readonly value: string;
  readonly password: boolean;
}

export interface ExtensionUiDto {
  /** Long tasks an extension says it is doing. */
  readonly progress: { extensionId: string; id: string; text: string }[];
  readonly commands: { extensionId: string; id: string; title: string }[];
  readonly menus: {
    extensionId: string;
    location: string;
    command: string;
    title: string;
    /** Set for `extension/mount/context`: the folder the menu belongs to. */
    directoryId: string | null;
  }[];
  readonly statusItems: {
    extensionId: string;
    id: string;
    text: string;
    tooltip: string;
    command: string | null;
  }[];
  readonly views: {
    extensionId: string;
    extensionName: string;
    version: string;
    dev: boolean;
    id: string;
    title: string;
    location: 'sidebar' | 'panel' | 'main';
    entry: string;
    /** The icon file inside the package, if the view has one; the app reads it by `viewIcon`. */
    icon: string | null;
    badge: number | null;
  }[];
  readonly keybindings: { extensionId: string; command: string; key: string }[];
  readonly itemFields: {
    extensionId: string;
    label: string;
    pointer: string;
    type: 'text' | 'url' | 'number' | 'date' | 'badge';
  }[];
  readonly prompts: ExtensionPromptDto[];
}

export type ExtensionUiEvent =
  | { readonly type: 'changed' }
  | {
      readonly type: 'message';
      readonly level: 'info' | 'warning' | 'error';
      readonly text: string;
    }
  | { readonly type: 'reveal'; readonly extensionId: string; readonly viewId: string }
  | {
      readonly type: 'post';
      readonly extensionId: string;
      readonly viewId: string;
      readonly message: unknown;
    };
