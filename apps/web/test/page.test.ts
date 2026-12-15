import { describe, expect, it } from 'vitest';
import { createBridge } from '../src/bridge.js';
import { dataClient, type WorkerLike } from '../src/dataClient.js';
import { installGlobals } from '../src/platform/globals.js';
import type { ToWorker } from '../src/protocol.js';
import { redirectSignIn, returnPath, returned } from '../src/signIn.js';
import { sessionStore, textStore, type KeyValue } from '../src/stores.js';

function memory(): KeyValue {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('signing in by leaving the page', () => {
  const start = async () => {
    const tab = memory();
    let went = '';
    const authorize = redirectSignIn(tab, 'http://127.0.0.1:8787', (url) => (went = url));
    const attempt = await authorize({
      server: 'http://127.0.0.1:8787',
      state: 'the-state',
      codeVerifier: 'the-verifier',
      url: (redirectUri) => `/authorize?redirect_uri=${redirectUri}`,
      complete: () => Promise.resolve(),
    });
    expect(went).toBe('/authorize?redirect_uri=http://127.0.0.1:8787/callback');
    return { tab, attempt };
  };
  const back = (query: string) => new URL(`http://127.0.0.1:8787/callback?${query}`);

  it('accepts only the answer to its own question, once', async () => {
    const { tab } = await start();
    expect(returned(tab, back('code=c&state=other'))).toBeUndefined();
    expect(returned(tab, new URL('http://127.0.0.1:8787/?code=c&state=the-state'))).toBeUndefined();
    expect(returned(tab, back('code=c&state=the-state'))).toEqual({
      server: 'http://127.0.0.1:8787',
      code: 'c',
      codeVerifier: 'the-verifier',
      redirectUri: 'http://127.0.0.1:8787/callback',
    });
    expect(returned(tab, back('code=c&state=the-state'))).toBeUndefined();
  });

  it('forgets a cancelled attempt', async () => {
    const { tab, attempt } = await start();
    attempt.close();
    expect(returned(tab, back('code=c&state=the-state'))).toBeUndefined();
  });

  it('keeps the session and the assistant history in site storage', async () => {
    const storage = memory();
    const session = sessionStore(storage);
    expect(await session.available()).toBe(true);
    expect(await session.load()).toBeUndefined();
    const saved = { server: 's', userId: 'u', email: 'e@example.com', refreshToken: 'r' };
    await session.save(saved);
    expect(await session.load()).toEqual(saved);
    await session.clear();
    expect(await session.load()).toBeUndefined();
    const text = textStore(storage, 'k');
    expect(await text.load()).toBeUndefined();
    await text.save('hello');
    expect(await text.load()).toBe('hello');
  });
});

describe('what the screens talk to', () => {
  const seen: string[] = [];
  const web = createBridge({
    viewDocument: () => Promise.resolve(null),
    data: (channel) => {
      seen.push(channel);
      return Promise.resolve({ ok: true, value: [] });
    },
    domains: {},
  });
  const api = web.bridge;

  it('sends calendar calls to the worker and checks their parameters', async () => {
    expect((await api.directories.list({})).ok).toBe(true);
    expect(seen).toEqual(['directories.list']);
    const bad = await api.search.query({} as never);
    expect(bad.ok ? '' : bad.error.code).toBe('IPC_INVALID_PARAMS');
    expect(seen).toHaveLength(1);
    expect('xhost' in api).toBe(false);
    expect(api.platform).toBe('web');
  });

  it('answers desktop-only requests itself', async () => {
    const capture = await api.capture.state({});
    expect(capture.ok ? '' : capture.error.code).toBe('IPC_FORBIDDEN');
  });

  it('passes changes and events to whoever is listening', () => {
    const got: unknown[] = [];
    const offChange = api.onChange((b) => got.push(b.seq));
    const offEvent = api.onEvent((e) => got.push(e.type));
    const batch = { aclVersion: 0, seq: 7, groupId: 'g', entities: [] };
    web.changed(batch);
    web.emit({ type: 'account' });
    offChange();
    offEvent();
    web.changed(batch);
    web.emit({ type: 'account' });
    expect(got).toEqual([7, 'account']);
  });

  it('matches answers from the worker to the calls that asked', async () => {
    const sent: ToWorker[] = [];
    const worker: WorkerLike = { postMessage: (m) => sent.push(m), onmessage: null };
    const changes: number[] = [];
    const client = dataClient(worker, (b) => changes.push(b.seq));
    const started = client.start('UTC');
    worker.onmessage?.({ data: { type: 'ready' } });
    await started;
    const first = client.call('a', {});
    const second = client.call('b', {});
    worker.onmessage?.({ data: { type: 'result', id: 2, result: { ok: true, value: 'two' } } });
    worker.onmessage?.({ data: { type: 'result', id: 1, result: { ok: true, value: 'one' } } });
    worker.onmessage?.({
      data: { type: 'change', batch: { aclVersion: 0, seq: 3, groupId: 'g', entities: [] } },
    });
    expect(await first).toEqual({ ok: true, value: 'one' });
    expect(await second).toEqual({ ok: true, value: 'two' });
    expect(changes).toEqual([3]);
    const failing = client.start('UTC');
    worker.onmessage?.({ data: { type: 'fatal', message: 'no storage' } });
    await expect(failing).rejects.toThrow('no storage');
  });

  it('provides the two Node globals the data rules use', () => {
    const target: Record<string, unknown> = {};
    installGlobals(target);
    const buffer = target.Buffer as {
      from(v: string | Uint8Array, e?: 'base64'): { toString(e?: string): string };
      byteLength(s: string): number;
    };
    expect(buffer.byteLength('é')).toBe(2);
    const bytes = buffer.from('aGk=', 'base64');
    expect(bytes.toString()).toBe('hi');
    expect(buffer.from('hi').toString('base64')).toBe('aGk=');
    expect(target.process).toBeDefined();
  });
});

describe('where the web app lands after signing in', () => {
  it('goes back to the calendar page it left, and never off this site', () => {
    expect(returnPath('/user/pat/calendar?event=abc')).toBe('/user/pat/calendar?event=abc');
    expect(returnPath('/user/pat/calendar')).toBe('/user/pat/calendar');
    expect(returnPath('/app')).toBe('/user');
    expect(returnPath(null)).toBe('/user');
    expect(returnPath('//evil.example/x')).toBe('/user');
    expect(returnPath('https://evil.example')).toBe('/user');
    expect(returnPath('/user/pat/extensions')).toBe('/user');
  });
});
