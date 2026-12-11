/** Extensions do not run in the browser yet: the screens see none, and installing says why. */
import type { ExtensionUiDto } from '@chrono/app/ipc/contract';
import type { Handle } from './bridge.js';

const NOTHING: ExtensionUiDto = {
  commands: [],
  menus: [],
  statusItems: [],
  progress: [],
  views: [],
  keybindings: [],
  itemFields: [],
  prompts: [],
};

export const noExtensions: Handle = (channel) => {
  const ok = (value: unknown) => Promise.resolve({ ok: true, value } as const);
  switch (channel) {
    case 'extensions.list':
      return ok([]);
    case 'extensions.ui':
      return ok(NOTHING);
    case 'extensions.dev':
      return ok({ panel: null });
    default:
      return Promise.resolve({
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Extensions are not available in the browser yet. Use the desktop app.',
        },
      });
  }
};
