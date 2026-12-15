/**
 * Fetches an address that an approved extension declared as shared (prompt 12 §6) once for everyone.
 * The request is the server's own: nothing about the person asking goes with it.
 */
import { isIP } from 'node:net';
import { isBlockedAddress, type Resolver, type Transport } from '@kalends/host/network';

export interface Reach {
  readonly resolve: Resolver;
  readonly transport: Transport;
}

export interface Fetched {
  readonly status: number;
  readonly headers: Record<string, string>;
  /** Base64. */
  readonly body: string;
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 100;
const TIMEOUT_MS = 30_000;
/** A failing website is not asked again for this long. */
const RETRY_MS = 5 * 60_000;
const KEPT_HEADERS = ['content-type', 'date', 'etag', 'last-modified'];

export function sharedCache(reach: Reach, now: () => number, appVersion: string) {
  const cache = new Map<string, { answer: Fetched | undefined; freshUntil: number }>();
  const running = new Map<string, Promise<Fetched | undefined>>();

  const fetchOnce = async (address: string): Promise<Fetched | undefined> => {
    const url = new URL(address);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || isIP(host) !== 0) return undefined;
    const addresses = await reach.resolve(host);
    const ip = addresses[0];
    if (ip === undefined || addresses.some(isBlockedAddress)) return undefined;
    const res = await reach.transport({
      url,
      method: 'GET',
      headers: { accept: '*/*', 'user-agent': `Kalends/${appVersion} shared-fetch` },
      body: undefined,
      ip,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      maxBytes: MAX_BYTES,
    });
    if (res.status !== 200) return undefined;
    return {
      status: 200,
      headers: Object.fromEntries(
        Object.entries(res.headers).filter(([k]) => KEPT_HEADERS.includes(k.toLowerCase())),
      ),
      body: Buffer.from(res.body).toString('base64'),
    };
  };

  /** The kept answer while it is fresh, and the old one when the website fails. */
  return async (url: string, maxAgeMs: number): Promise<Fetched | undefined> => {
    const kept = cache.get(url);
    if (kept !== undefined && kept.freshUntil > now()) return kept.answer;
    let pending = running.get(url);
    if (pending === undefined) {
      pending = fetchOnce(url)
        .catch(() => undefined)
        .then((answer) => {
          if (cache.size >= MAX_ENTRIES && !cache.has(url)) {
            cache.delete(cache.keys().next().value ?? '');
          }
          const best = answer ?? cache.get(url)?.answer;
          cache.set(url, {
            answer: best,
            freshUntil: now() + (answer === undefined ? RETRY_MS : maxAgeMs),
          });
          running.delete(url);
          return best;
        });
      running.set(url, pending);
    }
    return pending;
  };
}
