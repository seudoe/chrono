import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeTransport } from '@synqroy/host/nodeTransport';

let server: Server;
let port = 0;
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/big') {
      res.end('x'.repeat(5000));
      return;
    }
    res.setHeader('content-type', 'text/plain');
    res.end(`${req.method ?? ''} ${req.headers.host ?? ''}`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.close();
});

const go = (url: string, maxBytes = 1000) =>
  nodeTransport({
    url: new URL(url),
    method: 'GET',
    headers: {},
    body: undefined,
    ip: '127.0.0.1',
    signal: new AbortController().signal,
    maxBytes,
  });

describe('nodeTransport', () => {
  it('connects to the checked address, not to what the name resolves to', async () => {
    // `.invalid` never resolves: reaching the server proves the pinned address was used.
    const res = await go(`http://pinned.invalid:${String(port)}/`);
    expect(Buffer.from(res.body).toString()).toBe(`GET pinned.invalid:${String(port)}`);
  });
  it('stops reading past the size cap', async () => {
    await expect(go(`http://pinned.invalid:${String(port)}/big`)).rejects.toThrow('too_large');
  });
});
