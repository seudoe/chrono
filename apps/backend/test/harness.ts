/** A real server on a temporary folder, with a signed-in client per device. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Options } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { startPostgres } from './postgres.js';

export async function startServer(env: Record<string, string> = {}, options: Options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kalends-server-'));
  const codes = new Map<string, string>();
  const clock = { now: Date.parse('2026-06-01T12:00:00Z') };
  // KALENDS_TEST_PG=1 runs the same tests on Postgres (an in-process engine) instead of SQLite.
  const postgres =
    process.env.KALENDS_TEST_PG === '1' && env.KALENDS_DB === undefined
      ? await startPostgres()
      : undefined;
  const config = loadConfig({
    KALENDS_DATA_DIR: dir,
    ...(postgres === undefined
      ? {}
      : { KALENDS_DB: 'postgres', KALENDS_DATABASE_URL: postgres.url }),
    ...env,
  });
  const server = await createServer(config, {
    mail: (email, code) => {
      codes.set(email, code);
    },
    now: () => clock.now,
    ...options,
  });

  const request = (path: string, init: RequestInit = {}) => server.app.request(path, init);
  const form = (path: string, fields: Record<string, string>) =>
    request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });

  /** Walks the browser pages and returns what the device gets back. */
  async function authorize(email: string, deviceName = 'Laptop', password?: string) {
    const verifier = randomBytes(32).toString('base64url');
    const redirectUri = 'http://127.0.0.1:5555/callback';
    const query = new URLSearchParams({
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      state: 'state-123456',
      redirect_uri: redirectUri,
      device_name: deviceName,
      platform: 'win32',
    });
    const first = await (await request(`/v1/desktop/authorize?${query.toString()}`)).text();
    const flow = /name="flow" value="([^"]+)"/.exec(first)?.[1] ?? '';
    let done: Response;
    if (password === undefined) {
      await form('/v1/desktop/email', { flow, email });
      done = await form('/v1/desktop/verify', { flow, email, otp: codes.get(email) ?? '' });
    } else {
      done = await form('/v1/desktop/password', { flow, email, password });
    }
    const location = new URL(done.headers.get('location') ?? 'http://missing');
    return { code: location.searchParams.get('code') ?? '', verifier, redirectUri, location };
  }

  const post = (path: string, body: unknown, token?: string, method = 'POST') =>
    request(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });

  async function signIn(email: string, deviceName = 'Laptop', password?: string) {
    const { code, verifier, redirectUri } = await authorize(email, deviceName, password);
    const response = await post('/v1/desktop/token', {
      code,
      codeVerifier: verifier,
      redirectUri,
    });
    const tokens = (await response.json()) as {
      accessToken: string;
      refreshToken: string;
      userId: string;
      deviceId: string;
    };
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the body
    const call = async <T = Record<string, unknown>>(
      method: string,
      path: string,
      body?: unknown,
    ): Promise<{ status: number; body: T }> => {
      const r = await request(path, {
        method,
        headers: {
          authorization: `Bearer ${tokens.accessToken}`,
          'content-type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const type = r.headers.get('content-type') ?? '';
      const value: unknown = type.includes('json') ? await r.json() : await r.text();
      return { status: r.status, body: value as T };
    };
    return { ...tokens, call };
  }

  return {
    server,
    clock,
    codes,
    request,
    post,
    form,
    authorize,
    signIn,
    async stop(): Promise<void> {
      await server.close();
      await postgres?.stop();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Windows keeps the database open until it is garbage collected.
      }
    },
  };
}
