import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';
import { extensionPackage } from '../test/packages.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => {
  s.stop();
});

const cookiesOf = (r: Response): Record<string, string> =>
  Object.fromEntries(
    r.headers.getSetCookie().map((c) => c.split(';')[0]?.split('=') as [string, string]),
  );

/** Signs in on the website the way a person does: through the shared sign-in pages. */
async function browser(email: string, extension: string) {
  const start = await s.request('/store/signin');
  const state = cookiesOf(start).chrono_store_state ?? '';
  const flow = new URL(start.headers.get('location') ?? '').searchParams.get('flow') ?? '';
  await s.form('/v1/desktop/email', { flow, email });
  const done = await s.form('/v1/desktop/verify', { flow, email, otp: s.codes.get(email) ?? '' });
  const back = new URL(done.headers.get('location') ?? '');
  const landed = await s.request(back.pathname + back.search, {
    headers: { cookie: `chrono_store_state=${state}` },
  });
  const cookie = `chrono_store=${cookiesOf(landed).chrono_store ?? ''}`;
  const get = (path: string) => s.request(path, { headers: { cookie } });
  const text = async (path: string) => (await get(path)).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(await text(`/store/x/${extension}`))?.[1] ?? '';
  const post = (path: string, fields: Record<string, string> = {}) =>
    s.request(path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf, ...fields }).toString(),
    });
  return { cookie, csrf, get, text, post, back };
}

const ID = 'acme.list';

describe('marketplace website', () => {
  it('shows only approved extensions, and lets a signed-in person review one', async () => {
    const { market, devAccounts } = s.server.deps;
    const devId = (await devAccounts.register('Dev', 'dev@example.com', 'correct horse')) ?? '';
    const dev = { userId: devId, isAdmin: false };
    market.claim(dev, 'acme');
    market.upload(dev, extensionPackage(ID, '1.0.0', { displayName: '<script>x</script>' }));

    expect((await s.request(`/store/x/${ID}`)).status).toBe(404);
    expect((await s.request(`/store/package/${ID}/1.0.0`)).status).toBe(404);
    expect(await (await s.request('/store')).text()).not.toContain(ID);

    market.approve(ID, '1.0.0');
    const open = await (await s.request('/store?q=acme')).text();
    expect(open).toContain(`/store/x/${ID}`);
    expect(open).not.toContain('<script>x</script>');
    expect((await s.request(`/store/package/${ID}/1.0.0`)).status).toBe(200);

    const reader = await browser('reader@example.com', ID);
    await reader.post(`/store/x/${ID}/review`, { stars: '4', text: 'Handy' });
    expect(await reader.text(`/store/x/${ID}`)).toContain('Handy');
    expect((await reader.post(`/store/x/${ID}/review`, { stars: '9' })).status).toBe(400);
    await reader.post(`/store/x/${ID}/review/delete`);
    expect(await reader.text(`/store/x/${ID}`)).not.toContain('Handy');

    market.revoke(ID, null, 'Bad');
    expect((await s.request(`/store/x/${ID}`)).status).toBe(404);
  });

  it('sends publishers to the developer pages, and has no admin controls of its own', async () => {
    const old = await s.request('/store/publish');
    expect(old.status).toBe(301);
    expect(old.headers.get('location')).toBe('/dev');
    expect((await s.request('/store/admin')).status).toBe(404);
  });

  it('refuses forms from elsewhere and sign-ins started elsewhere', async () => {
    const { market, devAccounts } = s.server.deps;
    const devId = devAccounts.list(10).find((d) => d.email === 'dev@example.com')?.id ?? '';
    market.upload({ userId: devId, isAdmin: false }, extensionPackage(ID, '2.0.0'));
    market.approve(ID, '2.0.0');
    const user = await browser('forms@example.com', ID);
    const forged = await s.request(`/store/x/${ID}/review`, {
      method: 'POST',
      headers: { cookie: user.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'stars=5',
    });
    expect(forged.status).toBe(403);
    const anonymous = await s.form(`/store/x/${ID}/review`, { stars: '5' });
    expect(anonymous.status).toBe(401);
    // A used code, and a link someone else started, give no session.
    const replay = await s.request(user.back.pathname + user.back.search);
    expect(replay.status).toBe(401);

    expect((await user.post('/store/signout')).status).toBe(303);
    expect((await user.post(`/store/x/${ID}/review`, { stars: '5' })).status).toBe(401);
  });
});
