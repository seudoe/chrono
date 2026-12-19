/**
 * AuthBroker (prompt 05 §7.2): OAuth 2 for extensions with Authorization Code + PKCE over a
 * loopback redirect (RFC 8252) or the Device Authorization Grant (RFC 8628). Tokens are held
 * here, encrypted at rest, and attached to requests by the NetworkBroker: extension code never
 * sees one. There is never a client secret.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { err, ok } from '@synqroy/core';
import type { Manifest } from '@synqroy/protocol';
import { extError, type ExtResult } from './errors.js';

export type AuthProvider = Manifest['contributes']['authProviders'][number];

interface Tokens {
  readonly access: string;
  readonly refresh?: string;
  readonly scopes: readonly string[];
  readonly connectedAt: string;
}

export interface Session {
  readonly provider: string;
  readonly label: string;
  readonly scopes: readonly string[];
  readonly connectedAt: string;
}

export interface AuthDeps {
  readonly provider: (extensionId: string, providerId: string) => AuthProvider | undefined;
  readonly providers: (extensionId: string) => readonly AuthProvider[];
  /** A form POST through the guarded network path; resolves to the parsed JSON body. */
  readonly post: (
    extensionId: string,
    url: string,
    form: Record<string, string>,
  ) => Promise<Record<string, unknown> | undefined>;
  readonly openExternal: (url: string) => void;
  /** Host-drawn consent; resolves true only if the user agreed. */
  readonly consent: (
    extensionId: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<boolean | undefined>;
  /** Shows the device code until `signal` aborts; resolves if the user closes it first. */
  readonly showCode: (extensionId: string, text: string, signal: AbortSignal) => Promise<void>;
  readonly load: (extensionId: string, providerId: string) => Promise<string | undefined>;
  readonly save: (extensionId: string, providerId: string, value: string) => Promise<boolean>;
  readonly remove: (extensionId: string, providerId: string) => Promise<void>;
  readonly now: () => string;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly timeoutMs?: number;
}

const b64url = (b: Buffer): string => b.toString('base64url');
export const challengeOf = (verifier: string): string =>
  b64url(createHash('sha256').update(verifier).digest());

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;

// Read through a function: the signal changes while we wait.
const aborted = (s: AbortSignal): boolean => s.aborted;

const secure = (url: string | undefined): url is string =>
  url !== undefined && (url.startsWith('https://') || url.startsWith('http://localhost'));

const failed = (message: string) => err(extError('AUTH_REQUIRED', message));

/** A one-shot server on 127.0.0.1 that accepts exactly the redirect carrying our `state`. */
async function loopback(state: string, signal: AbortSignal) {
  let done: (code: string | undefined) => void = () => undefined;
  const code = new Promise<string | undefined>((r) => {
    done = r;
  });
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
    res.end('You can close this tab and go back to Synqroy.');
    done(url.searchParams.get('code') ?? undefined);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const abort = (): void => {
    done(undefined);
  };
  signal.addEventListener('abort', abort);
  return {
    redirect: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/callback`,
    code,
    close: () => {
      signal.removeEventListener('abort', abort);
      server.close();
      server.closeAllConnections();
    },
  };
}

export class AuthBroker {
  constructor(private readonly deps: AuthDeps) {}

  private async tokens(extensionId: string, providerId: string): Promise<Tokens | undefined> {
    const raw = await this.deps.load(extensionId, providerId);
    return raw === undefined ? undefined : (JSON.parse(raw) as Tokens);
  }

  async session(extensionId: string, providerId: string): Promise<Session | null> {
    const provider = this.deps.provider(extensionId, providerId);
    const t = provider === undefined ? undefined : await this.tokens(extensionId, providerId);
    return provider === undefined || t === undefined
      ? null
      : { provider: provider.id, label: provider.label, ...pick(t) };
  }

  async sessions(extensionId: string): Promise<Session[]> {
    const out: Session[] = [];
    for (const p of this.deps.providers(extensionId)) {
      const s = await this.session(extensionId, p.id);
      if (s !== null) out.push(s);
    }
    return out;
  }

  async disconnect(extensionId: string, providerId: string): Promise<void> {
    await this.deps.remove(extensionId, providerId);
  }

  /** The access token for a request the broker is about to send; never given to extensions. */
  async tokenFor(extensionId: string, providerId: string): Promise<string | undefined> {
    return (await this.tokens(extensionId, providerId))?.access;
  }

  async refresh(extensionId: string, providerId: string): Promise<string | undefined> {
    const provider = this.deps.provider(extensionId, providerId);
    const t = await this.tokens(extensionId, providerId);
    if (provider === undefined || t?.refresh === undefined) return undefined;
    const body = await this.deps.post(extensionId, provider.tokenUrl, {
      grant_type: 'refresh_token',
      refresh_token: t.refresh,
      client_id: provider.clientId,
    });
    const access = text(body?.access_token);
    if (access === undefined) {
      await this.disconnect(extensionId, providerId);
      return undefined;
    }
    const next = { ...t, access, refresh: text(body?.refresh_token) ?? t.refresh };
    await this.deps.save(extensionId, providerId, JSON.stringify(next));
    return access;
  }

  async connect(
    extensionId: string,
    providerId: string,
    wanted: readonly string[] | undefined,
    signal: AbortSignal,
  ): Promise<ExtResult<Session>> {
    const provider = this.deps.provider(extensionId, providerId);
    if (provider === undefined) {
      return err(extError('NOT_FOUND', 'That sign-in provider is not declared.'));
    }
    // Only scopes the manifest declared can be requested.
    const scopes = wanted ?? provider.scopes;
    if (scopes.some((s) => !provider.scopes.includes(s))) {
      return err(extError('CAPABILITY_MISSING', 'That scope was not declared.'));
    }
    const agreed = await this.deps.consent(
      extensionId,
      `Sign in to ${provider.label} (${new URL(provider.tokenUrl).host}). ` +
        `This extension, not Synqroy, receives access: ${scopes.join(', ') || 'basic access'}.`,
      signal,
    );
    if (agreed !== true) return failed('The sign-in was not allowed.');
    const body =
      provider.flow === 'device'
        ? await this.device(extensionId, provider, scopes, signal)
        : await this.pkce(extensionId, provider, scopes, signal);
    const access = text(body?.access_token);
    if (access === undefined) return failed('The sign-in did not finish.');
    const refresh = text(body?.refresh_token);
    const t: Tokens = {
      access,
      ...(refresh === undefined ? {} : { refresh }),
      scopes: [...scopes],
      connectedAt: this.deps.now(),
    };
    if (!(await this.deps.save(extensionId, providerId, JSON.stringify(t)))) {
      return err(extError('INTERNAL', 'This computer has no secure storage for the sign-in.'));
    }
    return ok({ provider: provider.id, label: provider.label, ...pick(t) });
  }

  private async pkce(
    extensionId: string,
    provider: AuthProvider,
    scopes: readonly string[],
    signal: AbortSignal,
  ): Promise<Record<string, unknown> | undefined> {
    if (!secure(provider.authorizeUrl)) return undefined;
    const verifier = b64url(randomBytes(48));
    const state = b64url(randomBytes(24));
    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(this.deps.timeoutMs ?? 5 * 60_000),
    ]);
    const server = await loopback(state, deadline);
    try {
      const url = new URL(provider.authorizeUrl);
      const query = {
        response_type: 'code',
        client_id: provider.clientId,
        redirect_uri: server.redirect,
        scope: scopes.join(' '),
        state,
        code_challenge: challengeOf(verifier),
        code_challenge_method: 'S256',
      };
      for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
      this.deps.openExternal(url.href);
      const code = await server.code;
      if (code === undefined) return undefined;
      return await this.deps.post(extensionId, provider.tokenUrl, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: server.redirect,
        client_id: provider.clientId,
        code_verifier: verifier,
      });
    } finally {
      server.close();
    }
  }

  private async device(
    extensionId: string,
    provider: AuthProvider,
    scopes: readonly string[],
    signal: AbortSignal,
  ): Promise<Record<string, unknown> | undefined> {
    if (provider.deviceUrl === undefined) return undefined;
    const start = await this.deps.post(extensionId, provider.deviceUrl, {
      client_id: provider.clientId,
      scope: scopes.join(' '),
    });
    const deviceCode = text(start?.device_code);
    const userCode = text(start?.user_code);
    const verify = text(start?.verification_uri) ?? text(start?.verification_url);
    if (deviceCode === undefined || userCode === undefined || !secure(verify)) return undefined;

    const closed = new AbortController();
    const finished = new AbortController();
    const expires = Math.min(Number(start?.expires_in ?? 900), 1800) * 1000;
    const stop = AbortSignal.any([signal, closed.signal, AbortSignal.timeout(expires)]);
    void this.deps
      .showCode(extensionId, `Enter the code ${userCode} at ${verify}`, finished.signal)
      .then(() => {
        if (!finished.signal.aborted) closed.abort();
      });
    this.deps.openExternal(verify);
    let interval = Math.max(Number(start?.interval ?? 5), 1) * 1000;
    try {
      while (!stop.aborted) {
        await this.deps.sleep(interval, stop);
        if (aborted(stop)) break;
        const body = await this.deps.post(extensionId, provider.tokenUrl, {
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code: deviceCode,
          client_id: provider.clientId,
        });
        if (text(body?.access_token) !== undefined) return body;
        if (body?.error === 'slow_down') interval += 5000;
        else if (body?.error !== 'authorization_pending') return undefined;
      }
      return undefined;
    } finally {
      finished.abort();
    }
  }
}

const pick = (t: Tokens): Pick<Session, 'scopes' | 'connectedAt'> => ({
  scopes: t.scopes,
  connectedAt: t.connectedAt,
});
