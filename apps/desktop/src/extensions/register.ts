import { protocol } from 'electron';
import { EXT_SCHEME } from './config.js';

/** Must run before `app.whenReady()`. No `bypassCSP`: our CSP headers are the point. */
export function registerExtensionScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: EXT_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    },
  ]);
}
