import { describe, expect, it, vi } from 'vitest';
import { RateLimiter, TokenBucket } from './rate.js';
import {
  NetworkBroker,
  isBlockedAddress,
  type AuditEntry,
  type NetworkBrokerDeps,
  type TransportRequest,
  type TransportResponse,
} from './network.js';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function setup(
  opts: {
    resolve?: (h: string) => string[];
    respond?: (req: TransportRequest) => TransportResponse | Promise<TransportResponse>;
    extra?: Partial<NetworkBrokerDeps>;
  } = {},
) {
  const calls: TransportRequest[] = [];
  const audit: AuditEntry[] = [];
  const broker = new NetworkBroker({
    resolve: (h) => Promise.resolve((opts.resolve ?? (() => ['93.184.216.34']))(h)),
    transport: async (req) => {
      calls.push(req);
      return (
        opts.respond ??
        (() => ({
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: enc('{"a":1}'),
        }))
      )(req);
    },
    audit: (e) => audit.push(e),
    appVersion: '1.0.0',
    timeoutMs: 200,
    maxResponseBytes: 1000,
    maxRedirects: 5,
    maxConcurrent: 6,
    ...opts.extra,
  });
  const ctx = {
    extensionId: 'acme.sync',
    approvedOrigins: ['https://api.acme.com', 'https://*.cdn.acme.com'],
    dev: false,
  };
  return { broker, calls, audit, ctx };
}

describe('@security G2 address classification', () => {
  it.each([
    '0.0.0.0',
    '127.0.0.1',
    '127.1.2.3',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '100.127.255.255',
    '224.0.0.1',
    '255.255.255.255',
    '198.18.0.1',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::a00:1',
    '2002:7f00:1::',
    '2002:a9fe:a9fe::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2001:db8::1',
    'fec0::1',
    'not-an-ip',
  ])('blocks %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });
  it.each([
    '93.184.216.34',
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '100.63.0.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
  ])('allows %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe('@security G2 network broker', () => {
  it('serves an approved origin and pins the checked address', async () => {
    const { broker, calls, ctx, audit } = setup();
    const r = await broker.fetch(ctx, { url: 'https://api.acme.com/v1/events?x=1' });
    expect(r.ok && r.value.body).toBe('{"a":1}');
    expect(calls[0]?.ip).toBe('93.184.216.34');
    expect(calls[0]?.headers['User-Agent']).toBe('Kalends-Extension/1.0.0 (acme.sync)');
    expect(audit).toEqual([
      { origin: 'https://api.acme.com', method: 'GET', status: 200, bytes: 7, outcome: 'ok' },
    ]);
  });

  it.each([
    'https://evil.com/',
    'https://api.acme.com.evil.com/',
    'https://acme.com/',
    'https://api.acme.com:8443/',
    'http://api.acme.com/',
    'ftp://api.acme.com/',
    'https://user:pw@api.acme.com/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://169.254.169.254/latest/meta-data',
    'https://cdn.acme.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not a url',
  ])('refuses %s without touching the network', async (url) => {
    const { broker, calls, ctx } = setup();
    const r = await broker.fetch(ctx, { url });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it('allows declared wildcard subdomains only', async () => {
    const { broker, ctx } = setup();
    expect((await broker.fetch(ctx, { url: 'https://img.cdn.acme.com/a.png' })).ok).toBe(true);
    expect((await broker.fetch(ctx, { url: 'https://a.b.cdn.acme.com/a.png' })).ok).toBe(true);
    expect((await broker.fetch(ctx, { url: 'https://evilcdn.acme.com/a.png' })).ok).toBe(false);
  });

  it('refuses a host that resolves to a private address (and any mixed answer)', async () => {
    for (const answer of [
      ['127.0.0.1'],
      ['10.1.2.3'],
      ['169.254.169.254'],
      ['93.184.216.34', '192.168.0.9'],
      ['::1'],
      ['::ffff:127.0.0.1'],
    ]) {
      const { broker, calls, ctx } = setup({ resolve: () => answer });
      const r = await broker.fetch(ctx, { url: 'https://api.acme.com/' });
      expect(r.ok, answer.join()).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  it('pins the address, so a DNS answer that changes later cannot redirect the connection', async () => {
    let n = 0;
    const { broker, calls, ctx } = setup({
      resolve: () => (n++ === 0 ? ['93.184.216.34'] : ['127.0.0.1']),
    });
    await broker.fetch(ctx, { url: 'https://api.acme.com/' });
    expect(calls[0]?.ip).toBe('93.184.216.34');
    expect(n).toBe(1);
  });

  it('re-validates every redirect hop', async () => {
    const hop = (to: string) => () => ({ status: 302, headers: { location: to }, body: enc('') });
    for (const to of [
      'https://evil.com/',
      'http://api.acme.com/',
      'https://127.0.0.1/',
      'https://169.254.169.254/x',
    ]) {
      const { broker, calls, ctx } = setup({ respond: hop(to) });
      const r = await broker.fetch(ctx, { url: 'https://api.acme.com/' });
      expect(r.ok, to).toBe(false);
      expect(calls.length).toBe(1);
    }
    // A hop to an approved host that now resolves privately is refused too.
    const { broker, calls, ctx } = setup({
      resolve: (h) => (h === 'img.cdn.acme.com' ? ['10.0.0.5'] : ['93.184.216.34']),
      respond: hop('https://img.cdn.acme.com/x'),
    });
    expect((await broker.fetch(ctx, { url: 'https://api.acme.com/' })).ok).toBe(false);
    expect(calls.length).toBe(1);
  });

  it('follows redirects up to the cap', async () => {
    const { broker, calls, ctx } = setup({
      respond: () => ({
        status: 302,
        headers: { location: 'https://api.acme.com/again' },
        body: enc(''),
      }),
    });
    const r = await broker.fetch(ctx, { url: 'https://api.acme.com/' });
    expect(r.ok).toBe(false);
    expect(calls.length).toBe(6);
  });

  it('strips ambient credentials and hop-by-hop headers', async () => {
    const { broker, calls, ctx } = setup();
    await broker.fetch(ctx, {
      url: 'https://api.acme.com/',
      headers: {
        Cookie: 'a=b',
        Authorization: 'Bearer stolen',
        'Proxy-Authorization': 'x',
        Host: 'evil.com',
        'User-Agent': 'fake',
        Connection: 'upgrade',
        'X-Ok': '1',
      },
    });
    const h = calls[0]?.headers ?? {};
    expect(
      Object.keys(h)
        .map((k) => k.toLowerCase())
        .sort(),
    ).toEqual(['user-agent', 'x-ok']);
    expect(h['User-Agent']).toMatch(/^Kalends-Extension/);
  });

  it('drops Set-Cookie from responses and base64-encodes binary bodies', async () => {
    const { broker, ctx } = setup({
      respond: () => ({
        status: 200,
        headers: { 'set-cookie': 'sid=1', 'content-type': 'image/png' },
        body: new Uint8Array([1, 2, 3]),
      }),
    });
    const r = await broker.fetch(ctx, { url: 'https://api.acme.com/i.png' });
    expect(r.ok && r.value.headers['set-cookie']).toBeUndefined();
    expect(r.ok && r.value.bodyEncoding).toBe('base64');
  });

  it('attaches the OAuth token itself, never across origins, and refreshes once on 401', async () => {
    let n = 0;
    const refresh = vi.fn(() => Promise.resolve('new-token'));
    const { broker, calls, ctx } = setup({
      extra: { tokenFor: () => Promise.resolve('old-token'), refresh },
      respond: (req) =>
        req.headers.Authorization === 'Bearer old-token'
          ? { status: 401, headers: {}, body: enc('') }
          : { status: 200, headers: {}, body: enc(String(n++)) },
    });
    const r = await broker.fetch(ctx, { url: 'https://api.acme.com/', auth: 'github' });
    expect(r.ok && r.value.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.headers.Authorization)).toEqual([
      'Bearer old-token',
      'Bearer new-token',
    ]);

    const cross = setup({
      extra: { tokenFor: () => Promise.resolve('tok') },
      respond: (req) =>
        req.url.hostname === 'api.acme.com'
          ? { status: 302, headers: { location: 'https://img.cdn.acme.com/x' }, body: enc('') }
          : { status: 200, headers: {}, body: enc('ok') },
    });
    await cross.broker.fetch(cross.ctx, { url: 'https://api.acme.com/', auth: 'github' });
    expect(cross.calls[1]?.headers.Authorization).toBeUndefined();
  });

  it('refuses an unknown connection id', async () => {
    const { broker, ctx, calls } = setup({ extra: { tokenFor: () => Promise.resolve(undefined) } });
    const r = await broker.fetch(ctx, { url: 'https://api.acme.com/', auth: 'nope' });
    expect(!r.ok && r.error.code).toBe('AUTH_REQUIRED');
    expect(calls).toEqual([]);
  });

  it('times out, caps concurrency and maps oversize responses', async () => {
    const hang = setup({
      respond: (req) =>
        new Promise<TransportResponse>((_, rej) => {
          req.signal.addEventListener('abort', () => {
            rej(new Error('abort'));
          });
        }),
    });
    const slow = await hang.broker.fetch(hang.ctx, {
      url: 'https://api.acme.com/',
      timeoutMs: 100,
    });
    expect(!slow.ok && slow.error.code).toBe('NETWORK_TIMEOUT');

    const busy = setup({
      respond: (req) =>
        new Promise<TransportResponse>((_, rej) => {
          req.signal.addEventListener('abort', () => {
            rej(new Error('abort'));
          });
        }),
    });
    const pending = Array.from({ length: 6 }, () =>
      busy.broker.fetch(busy.ctx, { url: 'https://api.acme.com/' }),
    );
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    const seventh = await busy.broker.fetch(busy.ctx, { url: 'https://api.acme.com/' });
    expect(!seventh.ok && seventh.error.code).toBe('TOO_MANY_REQUESTS_IN_FLIGHT');
    await Promise.all(pending);

    const big = setup({ respond: () => Promise.reject(new Error('too_large')) });
    const r = await big.broker.fetch(big.ctx, { url: 'https://api.acme.com/' });
    expect(!r.ok && r.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('honours cancellation', async () => {
    const ac = new AbortController();
    const { broker, ctx } = setup({
      extra: { timeoutMs: 5000 },
      respond: (req) =>
        new Promise<TransportResponse>((_, rej) => {
          req.signal.addEventListener('abort', () => {
            rej(new Error('abort'));
          });
        }),
    });
    const p = broker.fetch({ ...ctx, signal: ac.signal }, { url: 'https://api.acme.com/' });
    setTimeout(() => {
      ac.abort();
    }, 10);
    const r = await p;
    expect(!r.ok && r.error.code).toBe('CANCELLED');
  });

  it('allows http://localhost only for development installs', async () => {
    const dev = { extensionId: 'acme.sync', approvedOrigins: ['http://localhost:3000'], dev: true };
    const { broker } = setup({ resolve: () => ['127.0.0.1'] });
    expect((await broker.fetch(dev, { url: 'http://localhost:3000/x' })).ok).toBe(true);
    expect(
      (await broker.fetch({ ...dev, dev: false }, { url: 'http://localhost:3000/x' })).ok,
    ).toBe(false);
  });

  it('audits denials without bodies', async () => {
    const { broker, ctx, audit } = setup();
    await broker.fetch(ctx, { url: 'https://evil.com/steal', method: 'POST', body: 'secret' });
    expect(audit).toEqual([
      { origin: 'https://evil.com', method: 'POST', status: null, bytes: 0, outcome: 'denied' },
    ]);
  });
});

describe('rate limiting (G8)', () => {
  it('refills over time and reports retry-after', () => {
    const b = new TokenBucket({ perSecond: 10, burst: 3 }, 0);
    expect([b.take(0).ok, b.take(0).ok, b.take(0).ok, b.take(0).ok]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    const refused = b.take(0);
    expect(!refused.ok && refused.retryAfterMs).toBe(100);
    expect(b.take(150).ok).toBe(true);
    expect(b.take(10_000).ok).toBe(true);
  });
  it('keeps classes apart', () => {
    let t = 0;
    const rl = new RateLimiter(
      { a: { perSecond: 1, burst: 1 }, b: { perSecond: 1, burst: 1 } },
      () => t,
    );
    expect(rl.take('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(false);
    expect(rl.take('b').ok).toBe(true);
    t = 1000;
    expect(rl.take('a').ok).toBe(true);
  });
});

describe('binary request bodies', () => {
  it('sends the bytes themselves', async () => {
    const { broker, calls, ctx } = setup();
    await broker.fetch(ctx, {
      url: 'https://api.acme.com/upload',
      method: 'POST',
      body: 'AP8Q',
      bodyEncoding: 'base64',
    });
    expect([...(calls[0]?.body as Uint8Array)]).toEqual([0, 255, 16]);
  });
});

describe('@security shared answers', () => {
  const run = async (
    params: { url: string; method?: string; headers?: Record<string, string>; body?: string },
    answer: TransportResponse | undefined = {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: enc('kept'),
    },
  ) => {
    const asked: string[] = [];
    const s = setup({
      extra: {
        shared: (_id, url) => {
          asked.push(url);
          return Promise.resolve(answer);
        },
      },
    });
    const result = await s.broker.fetch(s.ctx, params);
    return { result, asked, sent: s.calls.length };
  };
  const url = 'https://api.acme.com/list';

  it('answers a plain request without reaching the website', async () => {
    const r = await run({ url });
    expect(r.result).toMatchObject({ ok: true, value: { body: 'kept' } });
    expect(r.sent).toBe(0);
  });

  it('is never asked about a request that carries something, or a refused address', async () => {
    for (const params of [
      { url, method: 'POST', body: 'x' },
      { url, headers: { Authorization: 'Bearer secret' } },
      { url, headers: { cookie: 'a=1' } },
      { url: 'https://other.example.com/list' },
    ]) {
      expect((await run(params)).asked).toEqual([]);
    }
  });

  it('fetches itself when there is no kept answer', async () => {
    const s = setup({ extra: { shared: () => Promise.reject(new Error('signed out')) } });
    expect((await s.broker.fetch(s.ctx, { url })).ok).toBe(true);
    expect(s.calls).toHaveLength(1);
  });
});
