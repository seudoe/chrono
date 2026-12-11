/**
 * Makes one request for an extension running in the web app, which a browser would not let the page
 * make itself. The page has already checked the user's approval; this end is what keeps the server
 * from being used to reach private machines, so it resolves and checks the address itself. Nothing
 * that passes through is stored or logged.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Hono } from 'hono';
import { z } from 'zod';
import { isBlockedAddress, type Resolver, type Transport } from '@chrono/host/network';
import { nodeTransport } from '@chrono/host/nodeTransport';
import type { Deps } from '../deps.js';
import { ApiError, jsonBody, maxBody, type Env } from '../http.js';

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
/** Headers that belong to the connection, or would carry this server's own identity. */
const NOT_FORWARDED =
  /^(host|cookie|connection|keep-alive|te|trailer|upgrade|content-length)$|^(proxy|transfer|sec)-/i;

const Body = z.object({
  url: z.string().max(4096),
  method: z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']),
  headers: z.record(z.string().max(100), z.string().max(8192)),
  /** Base64. */
  body: z.string().optional(),
});

export interface Reach {
  readonly resolve: Resolver;
  readonly transport: Transport;
}

const internet: Reach = {
  resolve: async (host) => (await lookup(host, { all: true })).map((a) => a.address),
  transport: nodeTransport,
};

const refused = (message: string): ApiError => new ApiError(403, 'ADDRESS_BLOCKED', message);

export function extensionRoutes(deps: Deps, reach: Reach = internet): Hono<Env> {
  const routes = new Hono<Env>();
  routes.post('/fetch', maxBody(2 * 1024 * 1024), async (c) => {
    deps.limit(`extfetch:${c.var.session.userId}`, 240, 60_000);
    const input = await jsonBody(c, Body);
    const url = URL.parse(input.url);
    if (url?.protocol !== 'https:' || url.username !== '' || url.password !== '') {
      throw refused('Only https addresses are allowed.');
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) !== 0) throw refused('IP addresses are not allowed.');
    const addresses = await reach.resolve(host).catch(() => []);
    const ip = addresses[0];
    if (ip === undefined) throw new ApiError(502, 'UPSTREAM_FAILED', 'The address was not found.');
    if (addresses.some(isBlockedAddress)) throw refused('That address is private.');
    const headers = Object.fromEntries(
      Object.entries(input.headers).filter(([name]) => !NOT_FORWARDED.test(name)),
    );
    try {
      const res = await reach.transport({
        url,
        method: input.method,
        headers,
        body: input.body === undefined ? undefined : Buffer.from(input.body, 'base64'),
        ip,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        maxBytes: MAX_RESPONSE_BYTES,
      });
      return c.json({
        status: res.status,
        headers: res.headers,
        body: Buffer.from(res.body).toString('base64'),
      });
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === 'too_large';
      throw new ApiError(
        502,
        tooLarge ? 'UPSTREAM_TOO_LARGE' : 'UPSTREAM_FAILED',
        tooLarge ? 'The response is too large.' : 'The request failed.',
      );
    }
  });
  return routes;
}
