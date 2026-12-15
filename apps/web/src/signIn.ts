/**
 * Signing in from the browser: the same PKCE flow as a device. The page leaves for the server's
 * sign-in page and comes back to `/callback`, so what it needs then waits in this tab's storage.
 */
import type { SignInAttempt } from '@chrono/app/control/stores';
import type { KeyValue } from './stores.js';

const KEY = 'chrono.signin';

interface Pending {
  readonly server: string;
  readonly state: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

export function redirectSignIn(
  tab: KeyValue,
  origin: string,
  go: (url: string) => void,
): (attempt: SignInAttempt) => Promise<{ close: () => void }> {
  return (attempt) => {
    const pending: Pending = {
      server: attempt.server,
      state: attempt.state,
      codeVerifier: attempt.codeVerifier,
      redirectUri: `${origin}/callback`,
    };
    tab.setItem(KEY, JSON.stringify(pending));
    go(attempt.url(pending.redirectUri));
    return Promise.resolve({
      close: () => {
        tab.removeItem(KEY);
      },
    });
  };
}

/** What `/callback` brought back, if this tab asked for it. Each answer is used once. */
export function returned(
  tab: KeyValue,
  url: URL,
): { server: string; code: string; codeVerifier: string; redirectUri: string } | undefined {
  if (url.pathname !== '/callback') return undefined;
  const text = tab.getItem(KEY);
  const code = url.searchParams.get('code');
  if (text === null || code === null) return undefined;
  const pending = JSON.parse(text) as Pending;
  if (url.searchParams.get('state') !== pending.state) return undefined;
  tab.removeItem(KEY);
  const { server, codeVerifier, redirectUri } = pending;
  return { server, code, codeVerifier, redirectUri };
}

/** Where to land after signing in: back where the person was, never somewhere off this site. */
export function returnPath(saved: string | null): string {
  if (saved === null || !/^\/(app|user\/[^/?#]+\/calendar)(\?[^#]*)?$/.test(saved)) return '/app';
  return saved;
}
