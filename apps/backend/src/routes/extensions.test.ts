import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { TransportRequest } from '@kalends/host/network';
import type { Deps } from '../deps.js';
import { ApiError, type Env } from '../http.js';
import { extensionRoutes } from './extensions.js';

const sent: TransportRequest[] = [];
const addresses: Record<string, string[]> = {
  'api.example.com': ['93.184.215.14'],
  'sneaky.example.com': ['93.184.215.14', '127.0.0.1'],
  'router.example.com': ['192.168.1.1'],
};

function server(): Hono<Env> {
  const app = new Hono<Env>();
  app.onError((e, c) =>
    c.json(
      { code: e instanceof ApiError ? e.code : 'ERR' },
      e instanceof ApiError ? e.status : 500,
    ),
  );
  app.use('*', async (c, next) => {
    c.set('session', { userId: 'u', deviceId: 'd' } as never);
    await next();
  });
  app.route(
    '/',
    extensionRoutes({ limit: () => undefined } as unknown as Deps, {
      resolve: (host) => Promise.resolve(addresses[host] ?? []),
      transport: (request) => {
        sent.push(request);
        if (request.url.pathname === '/big') return Promise.reject(new Error('too_large'));
        return Promise.resolve({
          status: 200,
          headers: { 'content-type': 'text/plain' },
          body: new TextEncoder().encode('hello'),
        });
      },
    }),
  );
  return app;
}

const ask = async (url: string, extra: object = {}) => {
  const res = await server().request('/fetch', {
    method: 'POST',
    body: JSON.stringify({ url, method: 'GET', headers: {}, ...extra }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

describe('requests made for web extensions', () => {
  it('connects to the address it checked, without connection or cookie headers', async () => {
    const res = await ask('https://api.example.com/x', {
      headers: { Cookie: 'a=1', Host: 'evil', Accept: 'text/plain', 'Proxy-Authorization': 'x' },
    });
    expect(res.json).toMatchObject({ status: 200, body: btoa('hello') });
    expect(sent.at(-1)?.ip).toBe('93.184.215.14');
    expect(sent.at(-1)?.headers).toEqual({ Accept: 'text/plain' });
  });

  it('refuses plain http, bare addresses and anything that resolves somewhere private', async () => {
    const before = sent.length;
    for (const url of [
      'http://api.example.com/',
      'https://127.0.0.1/',
      'https://[::1]/',
      'https://user:pw@api.example.com/',
      'https://sneaky.example.com/',
      'https://router.example.com/',
      'not a url',
    ]) {
      expect((await ask(url)).status, url).toBe(403);
    }
    expect(sent).toHaveLength(before);
  });

  it('reports a missing name or an oversized answer', async () => {
    expect((await ask('https://nowhere.example.com/')).json.code).toBe('UPSTREAM_FAILED');
    expect((await ask('https://api.example.com/big')).json.code).toBe('UPSTREAM_TOO_LARGE');
  });
});
