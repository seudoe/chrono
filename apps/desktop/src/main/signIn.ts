/**
 * The desktop half of signing in: the system browser opens the server's page, which comes back to a
 * one-time address on this computer.
 */
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Session, SessionStore, SignInAttempt } from '@synqroy/app/control/stores';

export interface Cipher {
  available(): Promise<boolean>;
  encrypt(plain: string): Promise<Buffer>;
  decrypt(blob: Buffer): Promise<string>;
}

/** The session file, with the refresh token encrypted by the operating system. */
export function sessionFile(path: string, cipher: Cipher): SessionStore {
  return {
    available: () => cipher.available(),
    load: async () => {
      try {
        const file = JSON.parse(await readFile(path, 'utf8')) as Session;
        const refreshToken = await cipher.decrypt(Buffer.from(file.refreshToken, 'base64'));
        return { ...file, refreshToken };
      } catch {
        return undefined;
      }
    },
    save: async (session) => {
      const blob = await cipher.encrypt(session.refreshToken);
      const file = { ...session, refreshToken: blob.toString('base64') };
      await writeFile(path, JSON.stringify(file), 'utf8');
    },
    clear: () => rm(path, { force: true }),
  };
}

export function loopbackSignIn(
  openExternal: (url: string) => Promise<void>,
): (attempt: SignInAttempt) => Promise<{ close: () => void }> {
  return async (attempt) => {
    const listener = createServer();
    const close = (): void => {
      listener.close();
      listener.closeAllConnections();
    };
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    const address = listener.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const redirectUri = `http://127.0.0.1:${String(port)}/callback`;

    listener.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', redirectUri);
      const code = url.searchParams.get('code');
      const page = (status: number, text: string): void => {
        res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
        res.end(text);
      };
      if (
        url.pathname !== '/callback' ||
        url.searchParams.get('state') !== attempt.state ||
        !code
      ) {
        page(400, 'This is not a sign-in Synqroy asked for.');
        return;
      }
      attempt.complete(code, redirectUri).then(
        () => {
          page(200, 'You are signed in. You can close this tab and go back to Synqroy.');
          close();
        },
        () => {
          page(500, 'Signing in did not work. Go back to Synqroy and try again.');
          close();
        },
      );
    });

    await openExternal(attempt.url(redirectUri));
    return { close };
  };
}
