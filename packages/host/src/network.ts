/**
 * NetworkBroker (prompt 05 §7.1, G2): the only way extension code reaches the internet. Origin
 * allowlist, SSRF guard on every hop, DNS pinned to the checked address, no ambient credentials,
 * size and time caps. The transport and resolver are injected, so the guard is tested without a
 * network and the production transport pins the address it was given.
 */
import { isIPv4, isIPv6 } from 'node:net';
import { wildcardMatches } from '@kalends/protocol';
import { err, ok } from '@kalends/core';
import { extError, type ExtError, type ExtResult } from './errors.js';

// ---- address classification -------------------------------------------------------------------

function v4Parts(ip: string): [number, number, number, number] | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (m === null) return undefined;
  const p = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as const;
  return p.every((n) => n <= 255) ? [p[0], p[1], p[2], p[3]] : undefined;
}

/** True for loopback, private, link-local, CGNAT, multicast, reserved and unspecified IPv4. */
export function isBlockedV4(ip: string): boolean {
  const p = v4Parts(ip);
  if (p === undefined) return true;
  const [a, b, c] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** Expands an IPv6 address to eight 16-bit groups, or undefined when malformed. */
export function expandV6(ip: string): number[] | undefined {
  let s = ip.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail !== null) {
    const v4 = v4Parts(tail[1] ?? '');
    if (v4 === undefined) return undefined;
    s =
      s.slice(0, s.length - (tail[1] ?? '').length) +
      `${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return undefined;
  const head = halves[0] === '' || halves[0] === undefined ? [] : halves[0].split(':');
  const rest = halves[1] === '' || halves[1] === undefined ? [] : halves[1].split(':');
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return undefined;
  const groups =
    halves.length === 1 ? head : [...head, ...Array<string>(missing).fill('0'), ...rest];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : Number.NaN));
  return nums.some(Number.isNaN) ? undefined : nums;
}

const v4FromGroups = (hi: number, lo: number): string =>
  `${String(hi >> 8)}.${String(hi & 255)}.${String(lo >> 8)}.${String(lo & 255)}`;

export function isBlockedV6(ip: string): boolean {
  const g = expandV6(ip);
  if (g === undefined) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g7 === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d) and NAT64 (64:ff9b::/96): judge the embedded v4.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
    return isBlockedV4(v4FromGroups(g6, g7));
  }
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isBlockedV4(v4FromGroups(g6, g7));
  }
  if (g0 === 0x2002) return isBlockedV4(v4FromGroups(g1, g2)); // 6to4
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation
  if ((g0 & 0xfe00) === 0xfc00) return true; // unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // link-local
  if ((g0 & 0xffc0) === 0xfec0) return true; // site-local (deprecated)
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  return false;
}

export function isBlockedAddress(ip: string): boolean {
  if (isIPv4(ip)) return isBlockedV4(ip);
  if (isIPv6(ip)) return isBlockedV6(ip);
  return true;
}

// ---- broker -----------------------------------------------------------------------------------

export interface TransportRequest {
  readonly url: URL;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array | undefined;
  /** The address the transport MUST connect to (already checked). */
  readonly ip: string;
  readonly signal: AbortSignal;
  readonly maxBytes: number;
}
export interface TransportResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;
export type Resolver = (hostname: string) => Promise<readonly string[]>;

export interface FetchParams {
  readonly url: string;
  readonly method?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | undefined;
  readonly bodyEncoding?: 'base64' | undefined;
  readonly auth?: string | undefined;
  readonly timeoutMs?: number | undefined;
}
export interface FetchResult {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly bodyEncoding: 'utf8' | 'base64';
  readonly url: string;
}

export interface AuditEntry {
  readonly origin: string;
  readonly method: string;
  readonly status: number | null;
  readonly bytes: number;
  readonly outcome: 'ok' | 'denied' | 'failed';
}

export interface NetworkBrokerDeps {
  readonly resolve: Resolver;
  readonly transport: Transport;
  readonly audit: (entry: AuditEntry, extensionId: string) => void;
  /** The OAuth access token for a connection (the extension never sees it). */
  readonly tokenFor?: (extensionId: string, connectionId: string) => Promise<string | undefined>;
  /** Refresh after a 401; resolves to the new token. */
  readonly refresh?: (extensionId: string, connectionId: string) => Promise<string | undefined>;
  /** An answer someone already fetched for everyone; undefined means fetch it here. */
  readonly shared?: (extensionId: string, url: string) => Promise<TransportResponse | undefined>;
  readonly appVersion: string;
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly maxRedirects: number;
  readonly maxConcurrent: number;
}

export interface CallerContext {
  readonly extensionId: string;
  /** Origins the user approved (manifest list, possibly with `https://*.host`). */
  readonly approvedOrigins: readonly string[];
  /** Development installs may use `http://localhost` and private addresses. */
  readonly dev: boolean;
  readonly signal?: AbortSignal;
}

const STRIP = new Set([
  'cookie',
  'authorization',
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'content-length',
  'user-agent',
  'proxy-authorization',
  'proxy-authenticate',
  'expect',
]);
const TEXTUAL =
  /^(text\/|application\/(json|xml|javascript|x-www-form-urlencoded)|[^;]*\+(json|xml))/i;

const denied = (message: string, data?: Record<string, unknown>): ExtError =>
  extError('NETWORK_ORIGIN_DENIED', message, data);
const failed = (
  code: 'NETWORK_FAILED' | 'NETWORK_TIMEOUT' | 'PAYLOAD_TOO_LARGE' | 'TOO_MANY_REQUESTS_IN_FLIGHT',
  message: string,
): ExtError => extError(code, message);

function originMatches(origin: string, approved: readonly string[]): boolean {
  return approved.some((a) => wildcardMatches(a, origin));
}

export class NetworkBroker {
  private readonly inFlight = new Map<string, number>();

  constructor(private readonly deps: NetworkBrokerDeps) {}

  async fetch(ctx: CallerContext, params: FetchParams): Promise<ExtResult<FetchResult>> {
    const count = this.inFlight.get(ctx.extensionId) ?? 0;
    if (count >= this.deps.maxConcurrent) {
      return err(failed('TOO_MANY_REQUESTS_IN_FLIGHT', 'Too many network requests at once.'));
    }
    this.inFlight.set(ctx.extensionId, count + 1);
    try {
      return await this.run(ctx, params);
    } finally {
      this.inFlight.set(ctx.extensionId, (this.inFlight.get(ctx.extensionId) ?? 1) - 1);
    }
  }

  private async run(ctx: CallerContext, params: FetchParams): Promise<ExtResult<FetchResult>> {
    let url: URL;
    try {
      url = new URL(params.url);
    } catch {
      return err(denied('The address is not valid.'));
    }
    let method = (params.method ?? 'GET').toUpperCase();
    let body: string | Uint8Array | undefined =
      params.bodyEncoding === 'base64' && params.body !== undefined
        ? Buffer.from(params.body, 'base64')
        : params.body;
    const userHeaders = Object.entries(params.headers ?? {}).filter(
      ([k]) => !STRIP.has(k.toLowerCase()),
    );
    const timeout = Math.min(params.timeoutMs ?? this.deps.timeoutMs, this.deps.timeoutMs);
    const timer = new AbortController();
    const kill = setTimeout(() => {
      timer.abort(new Error('timeout'));
    }, timeout);
    const signals = ctx.signal === undefined ? [timer.signal] : [timer.signal, ctx.signal];
    const signal = AbortSignal.any(signals);
    let token =
      params.auth === undefined
        ? undefined
        : await this.deps.tokenFor?.(ctx.extensionId, params.auth);
    if (params.auth !== undefined && token === undefined) {
      clearTimeout(kill);
      return err(extError('AUTH_REQUIRED', 'That connection is not signed in.'));
    }
    let retried = false;

    try {
      for (let hop = 0; hop <= this.deps.maxRedirects; hop++) {
        const checked = await this.check(ctx, url);
        if (!checked.ok) {
          this.deps.audit(
            {
              origin: url.origin,
              method,
              status: null,
              bytes: 0,
              outcome: 'denied',
            },
            ctx.extensionId,
          );
          return checked;
        }
        const headers: Record<string, string> = {
          'User-Agent': `Kalends-Extension/${this.deps.appVersion} (${ctx.extensionId})`,
        };
        for (const [k, v] of userHeaders) headers[k] = v;
        if (token !== undefined) headers.Authorization = `Bearer ${token}`;

        // Only a request that carries nothing of this person's can be answered for everyone.
        const plain =
          hop === 0 &&
          method === 'GET' &&
          body === undefined &&
          params.auth === undefined &&
          !Object.keys(params.headers ?? {}).some((k) => /^(authorization|cookie)$/i.test(k));
        const kept = plain
          ? await this.deps.shared?.(ctx.extensionId, url.href).catch(() => undefined)
          : undefined;

        let res: TransportResponse;
        try {
          res =
            kept ??
            (await this.deps.transport({
              url,
              method,
              headers,
              body,
              ip: checked.value,
              signal,
              maxBytes: this.deps.maxResponseBytes,
            }));
        } catch (e) {
          const timedOut = timer.signal.aborted;
          const tooBig = e instanceof Error && e.message === 'too_large';
          this.deps.audit(
            {
              origin: url.origin,
              method,
              status: null,
              bytes: 0,
              outcome: 'failed',
            },
            ctx.extensionId,
          );
          if (signal.aborted && !timedOut)
            return err(extError('CANCELLED', 'The request was cancelled.'));
          return err(
            tooBig
              ? failed('PAYLOAD_TOO_LARGE', 'The response is too large.')
              : timedOut
                ? failed('NETWORK_TIMEOUT', 'The request took too long.')
                : failed('NETWORK_FAILED', 'The request failed.'),
          );
        }
        this.deps.audit(
          {
            origin: url.origin,
            method,
            status: res.status,
            bytes: res.body.length,
            outcome: 'ok',
          },
          ctx.extensionId,
        );

        if (
          res.status === 401 &&
          params.auth !== undefined &&
          !retried &&
          this.deps.refresh !== undefined
        ) {
          retried = true;
          token = await this.deps.refresh(ctx.extensionId, params.auth);
          if (token === undefined) return err(extError('AUTH_REQUIRED', 'Sign in again.'));
          hop -= 1;
          continue;
        }
        if ([301, 302, 303, 307, 308].includes(res.status)) {
          const location = res.headers.location;
          if (location === undefined)
            return err(failed('NETWORK_FAILED', 'The redirect has no address.'));
          let next: URL;
          try {
            next = new URL(location, url);
          } catch {
            return err(failed('NETWORK_FAILED', 'The redirect address is not valid.'));
          }
          // The token never follows a redirect to another origin.
          if (next.origin !== url.origin) token = undefined;
          if (
            res.status === 303 ||
            ((res.status === 301 || res.status === 302) && method === 'POST')
          ) {
            method = 'GET';
            body = undefined;
          }
          url = next;
          if (hop === this.deps.maxRedirects)
            return err(failed('NETWORK_FAILED', 'Too many redirects.'));
          continue;
        }
        return ok(toResult(res, url));
      }
      return err(failed('NETWORK_FAILED', 'Too many redirects.'));
    } finally {
      clearTimeout(kill);
    }
  }

  /** Origin allowlist then SSRF guard. Returns the address to connect to. */
  private async check(ctx: CallerContext, url: URL): Promise<ExtResult<string>> {
    const local =
      ctx.dev &&
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if (url.protocol !== 'https:' && !local)
      return err(denied('Only https addresses are allowed.'));
    if (url.username !== '' || url.password !== '')
      return err(denied('Addresses with credentials are not allowed.'));
    if (
      !originMatches(url.origin, ctx.approvedOrigins) &&
      !(
        local &&
        originMatches(
          `http://localhost${url.port === '' ? '' : `:${url.port}`}`,
          ctx.approvedOrigins,
        )
      )
    ) {
      return err(
        denied(`${url.origin} is not an approved address for this extension.`, {
          origin: url.origin,
        }),
      );
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIPv4(host) || isIPv6(host)) {
      return ctx.dev || !isBlockedAddress(host)
        ? err(denied('IP addresses are not allowed.'))
        : err(denied('That address is not allowed.'));
    }
    let addresses: readonly string[];
    try {
      addresses = host === 'localhost' && local ? ['127.0.0.1'] : await this.deps.resolve(host);
    } catch {
      return err(failed('NETWORK_FAILED', 'The address could not be found.'));
    }
    if (addresses.length === 0)
      return err(failed('NETWORK_FAILED', 'The address could not be found.'));
    if (!ctx.dev && addresses.some(isBlockedAddress)) {
      return err(denied('That address points to a private network.'));
    }
    const first = addresses[0];
    return first === undefined
      ? err(failed('NETWORK_FAILED', 'The address could not be found.'))
      : ok(first);
  }
}

function toResult(res: TransportResponse, url: URL): FetchResult {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(res.headers)) {
    const key = k.toLowerCase();
    if (key === 'set-cookie' || key === 'set-cookie2') continue;
    headers[key] = v;
  }
  const textual = TEXTUAL.test(headers['content-type'] ?? '');
  const buf = Buffer.from(res.body);
  return {
    status: res.status,
    headers,
    body: textual ? buf.toString('utf8') : buf.toString('base64'),
    bodyEncoding: textual ? 'utf8' : 'base64',
    url: url.href,
  };
}
