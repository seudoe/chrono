import { protocol } from 'electron';
import { EXT_SCHEME } from '@synqroy/host/config';

/** No `bypassCSP`: our CSP headers are the point. */
export const EXTENSION_SCHEME_PRIVILEGES: Electron.CustomScheme = {
  scheme: EXT_SCHEME,
  // CORS: view pages have an opaque origin, so their own module scripts are cross-origin.
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    codeCache: true,
    corsEnabled: true,
  },
};

/** Must run before `app.whenReady()`, and Electron allows only one such call per process. */
export function registerExtensionScheme(): void {
  protocol.registerSchemesAsPrivileged([EXTENSION_SCHEME_PRIVILEGES]);
}
