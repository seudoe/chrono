import { writeFile } from 'node:fs/promises';
import { dialog, type BrowserWindow } from 'electron';
import type { IpcResult } from '@chrono/app/ipc/define';
import type { AccountController } from '@chrono/app/control/account';

async function answer(
  account: AccountController,
  channel: string,
  params: never,
  window: BrowserWindow | undefined,
  installed: () => Parameters<AccountController['otherExtensions']>[0],
): Promise<unknown> {
  const p = params as {
    server: string;
    mode: 'merge' | 'replace' | 'later';
    id: string;
    wipe: boolean;
    confirmEmail: string;
  };
  switch (channel) {
    case 'account.state':
      return account.state();
    case 'account.signIn':
      await account.signIn(p.server);
      return {};
    case 'account.cancelSignIn':
      account.cancelSignIn();
      return {};
    case 'account.choose':
      await account.choose(p.mode);
      return {};
    case 'account.signOut':
      await account.signOut();
      return {};
    case 'account.syncNow':
      await account.syncNow();
      return {};
    case 'account.issues':
      return account.issues();
    case 'account.dismiss':
      await account.dismiss(p.id);
      return {};
    case 'account.devices':
      return account.devices();
    case 'account.extensions':
      return account.otherExtensions(installed());
    case 'account.removeDevice':
      await account.removeDevice(p.id, p.wipe);
      return {};
    case 'account.exportData': {
      const content = await account.exportAccount();
      const options = { defaultPath: 'chrono-account.json' };
      const picked =
        window === undefined
          ? await dialog.showSaveDialog(options)
          : await dialog.showSaveDialog(window, options);
      if (picked.canceled || picked.filePath === '') return { saved: false };
      await writeFile(picked.filePath, content, 'utf8');
      return { saved: true };
    }
    case 'account.deleteAccount':
      await account.deleteAccount(p.confirmEmail);
      return {};
    default:
      throw new Error('Unknown request.');
  }
}

export async function handleAccountIpc(
  account: AccountController,
  channel: string,
  params: unknown,
  getWindow: () => BrowserWindow | undefined,
  installed: () => Parameters<AccountController['otherExtensions']>[0],
): Promise<IpcResult<unknown>> {
  try {
    return {
      ok: true,
      value: await answer(account, channel, params as never, getWindow(), installed),
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, error: { code: 'VALIDATION_FAILED', message } };
  }
}
