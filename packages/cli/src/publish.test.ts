import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, publish } from './publish.js';

const dir = mkdtempSync(join(tmpdir(), 'kalends-publish-'));
const env = { KALENDS_CONFIG_DIR: join(dir, 'config') };
const file = join(dir, 'x.chx');
let server: Server;
let url = '';
let got = '';

beforeAll(async () => {
  writeFileSync(file, 'package bytes');
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      got = `${req.method ?? ''} ${req.url ?? ''} ${body}`;
      const ok = req.headers.authorization === 'Bearer chx_good';
      res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          ok ? { id: 'acme.x', version: '1.0.0' } : { error: { message: 'Not valid.' } },
        ),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${String((server.address() as { port: number }).port)}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('publishing', () => {
  it('asks for a sign-in first, and keeps tokens away from unencrypted servers', async () => {
    await expect(publish(env, file)).rejects.toThrow('kalends login');
    expect(() => login(env, 'password', url)).toThrow('not a publishing token');
    expect(() => login(env, 'chx_good', 'http://example.com')).toThrow('https');
  });

  it('signs in to the public server unless told otherwise', () => {
    const own = { KALENDS_CONFIG_DIR: join(dir, 'default') };
    expect(login(own, 'chx_good')).toBe('https://kalends.onrender.com');
  });

  it('uploads the file with the saved token', async () => {
    login(env, 'chx_good', `${url}/store/publish`);
    expect(readFileSync(join(env.KALENDS_CONFIG_DIR, 'publish.json'), 'utf8')).toContain(url);
    expect(await publish(env, file)).toMatchObject({ id: 'acme.x', version: '1.0.0' });
    expect(got).toBe('POST /v1/market/publish package bytes');
  });

  it('passes on a refusal and a missing file', async () => {
    login(env, 'chx_bad', url);
    await expect(publish(env, file)).rejects.toThrow('Not valid.');
    await expect(publish(env, join(dir, 'nothing.chx'))).rejects.toThrow('does not exist');
  });
});
