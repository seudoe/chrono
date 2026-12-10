import { describe, expect, it } from 'vitest';
import { AuthBroker, challengeOf, type AuthDeps, type AuthProvider } from './auth.js';

const pkce: AuthProvider = {
  id: 'p',
  label: 'Provider',
  flow: 'code_pkce',
  authorizeUrl: 'https://id.example.com/authorize',
  tokenUrl: 'https://id.example.com/token',
  scopes: ['read', 'write'],
  clientId: 'client',
};
const device: AuthProvider = {
  ...pkce,
  id: 'd',
  flow: 'device',
  deviceUrl: 'https://id.example.com/device',
};

function setup(over: Partial<AuthDeps> = {}, badState = false) {
  const store = new Map<string, string>();
  const posts: Record<string, string>[] = [];
  let challenge = '';
  let polls = 0;
  const broker = new AuthBroker({
    provider: (_e, id) => [pkce, device].find((p) => p.id === id),
    providers: () => [pkce, device],
    post: (_e, url, form) => {
      posts.push(form);
      if (url.endsWith('/device')) {
        return Promise.resolve({
          device_code: 'dc',
          user_code: 'ABCD',
          verification_uri: 'https://id.example.com/code',
        });
      }
      if (form.grant_type === 'refresh_token') return Promise.resolve({ access_token: 'at2' });
      if (form.device_code !== undefined && ++polls < 3) {
        return Promise.resolve({ error: 'authorization_pending' });
      }
      return Promise.resolve({ access_token: 'at1', refresh_token: 'rt' });
    },
    // Plays the browser: follows the redirect the way a provider would.
    openExternal: (raw) => {
      const url = new URL(raw);
      challenge = url.searchParams.get('code_challenge') ?? '';
      const redirect = url.searchParams.get('redirect_uri');
      if (redirect === null) return;
      const state = badState ? 'forged' : (url.searchParams.get('state') ?? '');
      void fetch(`${redirect}?code=c1&state=${state}`);
    },
    consent: () => Promise.resolve(true),
    showCode: () => new Promise(() => undefined),
    load: (e, p) => Promise.resolve(store.get(`${e}/${p}`)),
    save: (e, p, v) => Promise.resolve(store.set(`${e}/${p}`, v).size > 0),
    remove: (e, p) => Promise.resolve(void store.delete(`${e}/${p}`)),
    now: () => '2026-12-10T00:00:00Z',
    sleep: () => Promise.resolve(),
    ...over,
  });
  return { broker, store, posts, challenge: () => challenge };
}
const signal = () => new AbortController().signal;

describe('AuthBroker', () => {
  it('signs in with PKCE and never returns a token', async () => {
    const t = setup();
    const r = await t.broker.connect('a.b', 'p', ['read'], signal());
    expect(r.ok && r.value.scopes).toEqual(['read']);
    expect(JSON.stringify(r)).not.toContain('at1');
    expect(challengeOf(t.posts[0]?.code_verifier ?? '')).toBe(t.challenge());
    expect(await t.broker.tokenFor('a.b', 'p')).toBe('at1');
    expect(await t.broker.refresh('a.b', 'p')).toBe('at2');
  });

  it('@security keeps each extension to its own connection', async () => {
    const t = setup();
    await t.broker.connect('a.b', 'p', undefined, signal());
    expect(await t.broker.tokenFor('evil.other', 'p')).toBeUndefined();
    await t.broker.disconnect('a.b', 'p');
    expect(await t.broker.session('a.b', 'p')).toBeNull();
  });

  it('@security ignores a redirect with the wrong state', async () => {
    const t = setup({ timeoutMs: 300 }, true);
    const r = await t.broker.connect('a.b', 'p', undefined, signal());
    expect(r.ok).toBe(false);
    expect(t.posts).toEqual([]);
  });

  it('refuses undeclared scopes and a declined consent without opening anything', async () => {
    const t = setup({ consent: () => Promise.resolve(false) });
    const scope = await t.broker.connect('a.b', 'p', ['admin'], signal());
    expect(!scope.ok && scope.error.code).toBe('CAPABILITY_MISSING');
    expect((await t.broker.connect('a.b', 'p', undefined, signal())).ok).toBe(false);
    expect(t.challenge()).toBe('');
  });

  it('polls the device flow until the user approves, and stops when they close the code', async () => {
    const t = setup();
    expect((await t.broker.connect('a.b', 'd', undefined, signal())).ok).toBe(true);
    const closed = setup({
      showCode: () => Promise.resolve(),
      sleep: () => new Promise((r) => setTimeout(r, 5)),
    });
    expect((await closed.broker.connect('a.b', 'd', undefined, signal())).ok).toBe(false);
  });
});
