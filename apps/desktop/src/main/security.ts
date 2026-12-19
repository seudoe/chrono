/** Hardening helpers (prompt 04 §11). Pure where possible so `@security` tests can assert them. */

export const APP_SCHEME = 'synqroy-app';
export const APP_ORIGIN = `${APP_SCHEME}://app`;
export const APP_URL = `${APP_ORIGIN}/index.html`;

/**
 * The renderer's CSP. `style-src 'unsafe-inline'` is required by React Aria's positioned popovers
 * and the virtualised lists, which set inline `style` attributes (documented deviation D3).
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  'frame-src synqroy-ext:',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export const isAppUrl = (url: string): boolean => {
  try {
    // `origin` is the opaque "null" for non-special schemes, so compare scheme and host.
    const u = new URL(url);
    return u.protocol === `${APP_SCHEME}:` && u.host === 'app';
  } catch {
    return false;
  }
};

/** http(s) only: no `file:`, `javascript:`, `data:` or custom schemes may leave the app. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname !== '';
  } catch {
    return false;
  }
}

/**
 * Permissions the renderer may hold, for the app origin only: notifications, and putting text on
 * the clipboard ("Copy" in the assistant), and the microphone for voice input. Reading the
 * clipboard and the camera stay refused.
 */
export function permissionAllowed(
  permission: string,
  requestingUrl: string,
  media: readonly string[] = [],
): boolean {
  const microphone =
    permission === 'media' && media.length > 0 && media.every((m) => m === 'audio');
  const allowed =
    microphone || permission === 'notifications' || permission === 'clipboard-sanitized-write';
  return allowed && isAppUrl(requestingUrl);
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export const WEB_PREFERENCES = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  spellcheck: true,
} as const;
