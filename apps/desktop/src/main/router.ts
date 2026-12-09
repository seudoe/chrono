import { ipcMain, shell, type IpcMainInvokeEvent, type BrowserWindow } from 'electron';
import { contract } from '../shared/ipc/contract.js';
import { findMethod, methodsOf, type IpcResult } from '../shared/ipc/define.js';
import { MAIN_DOMAINS } from '../data/handlers.js';
import type { DataClient } from './dataClient.js';
import { isAppUrl, isSafeExternalUrl } from './security.js';

const forbidden = (): IpcResult<never> => ({
  ok: false,
  error: { code: 'IPC_FORBIDDEN', message: 'This request is not allowed.' },
});

export interface RouterDeps {
  readonly data: DataClient;
  readonly getWindow: () => BrowserWindow | undefined;
  readonly setTheme: (t: { background: string; foreground: string; dark: boolean }) => void;
}

/** True only for the main window's own top frame on the app origin. */
export function senderAllowed(event: IpcMainInvokeEvent, win: BrowserWindow | undefined): boolean {
  if (win === undefined || win.isDestroyed()) return false;
  const frame = event.senderFrame;
  return (
    event.sender.id === win.webContents.id &&
    frame !== null &&
    frame === event.sender.mainFrame &&
    isAppUrl(frame.url)
  );
}

/** Registers one handler per contract method: verify sender → validate → route. */
export function registerRouter(deps: RouterDeps): void {
  for (const { domain, channel } of methodsOf(contract)) {
    ipcMain.handle(channel, async (event, raw: unknown): Promise<IpcResult<unknown>> => {
      if (!senderAllowed(event, deps.getWindow())) return forbidden();
      const def = findMethod(contract, channel);
      if (def === undefined) return forbidden();
      const parsed = def.params.safeParse(raw ?? {});
      if (!parsed.success) {
        return {
          ok: false,
          error: {
            code: 'IPC_INVALID_PARAMS',
            message: parsed.error.issues[0]?.message ?? 'Invalid parameters.',
          },
        };
      }
      if (!MAIN_DOMAINS.has(domain)) return deps.data.call(channel, parsed.data);
      if (channel === 'shell.openExternal') {
        const url = (parsed.data as { url: string }).url;
        if (!isSafeExternalUrl(url)) {
          return {
            ok: false,
            error: {
              code: 'VALIDATION_FAILED',
              message: 'Only http and https links can be opened.',
            },
          };
        }
        await shell.openExternal(url);
        return { ok: true, value: {} };
      }
      if (channel === 'window.setTheme') {
        deps.setTheme(parsed.data as { background: string; foreground: string; dark: boolean });
        return { ok: true, value: {} };
      }
      return forbidden();
    });
  }
}
