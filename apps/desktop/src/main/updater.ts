/**
 * Auto-update (prompt 04 §13): off unless the app is packaged, signed-capable and the user has
 * not disabled it. Channels: `stable` (default) and `beta`. Unsigned dev builds never update.
 */
import { app } from 'electron';
import type { DataClient } from './dataClient.js';

export interface UpdaterOptions {
  readonly data: DataClient;
  /** Tells the renderer something happened (shown as a toast). */
  readonly notify: (message: string) => void;
}

export function updatesAllowed(
  packaged: boolean,
  settings: Readonly<Record<string, unknown>>,
  env: NodeJS.ProcessEnv,
): boolean {
  if (!packaged) return false;
  if (env.SYNQROY_DISABLE_UPDATES === '1') return false;
  return settings['updates.enabled'] !== false;
}

export function updateChannel(settings: Readonly<Record<string, unknown>>): 'stable' | 'beta' {
  return settings['updates.channel'] === 'beta' ? 'beta' : 'stable';
}

export async function setupUpdater(opts: UpdaterOptions): Promise<void> {
  const r = await opts.data.call('settings.getAll', {});
  const settings = r.ok ? (r.value as Record<string, unknown>) : {};
  if (!updatesAllowed(app.isPackaged, settings, process.env)) return;
  try {
    const { autoUpdater } = await import('electron-updater');
    const channel = updateChannel(settings);
    autoUpdater.channel = channel;
    autoUpdater.allowPrerelease = channel === 'beta';
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-downloaded', (info) => {
      opts.notify(`Synqroy ${info.version} will be installed when you quit.`);
    });
    autoUpdater.on('error', (e) => {
      process.stderr.write(`updater: ${e.message}\n`);
    });
    await autoUpdater.checkForUpdates();
  } catch (e) {
    process.stderr.write(`updater: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}
