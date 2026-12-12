/** Installing a package: picking it, then agreeing to what it asks for (prompt 15 §7). */
import { create } from 'zustand';
import type { PendingInstallDto } from '../ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt } from './actions.js';
import { t } from './i18n.js';
import { openPage } from './layoutActions.js';

/** The package waiting for the person’s consent; the install page shows it. */
export const useInstall = create<{ pending: PendingInstallDto | undefined }>(() => ({
  pending: undefined,
}));

/** Shows the consent for a package, in the main view. */
export function askConsent(pending: PendingInstallDto): void {
  useInstall.setState({ pending });
  openPage('install');
}

export function pickPackage(kind: 'zip' | 'folder' | 'startup'): void {
  void attempt(async () => {
    const r = await unwrap(api.extensions.pickPackage({ kind }));
    if (r.pending !== null) askConsent(r.pending);
  }, t('ext.failed'));
}
