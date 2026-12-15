import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';
import { extensionPackage } from '../test/packages.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => {
  await s.stop();
});

/** A person on the website: the store reads the same login as /user. */
async function browser(email: string, extension: string) {
  const made = await s.form('/user/register', {
    name: 'Reader',
    email,
    password: 'correct horse battery',
    next: '/extensions',
  });
  expect(made.headers.get('location')).toBe('/extensions');
  const cookie = made.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  const get = (path: string) => s.request(path, { headers: { cookie } });
  const text = async (path: string) => (await get(path)).text();
  const csrf =
    /name="csrf" value="([^"]+)"/.exec(await text(`/extensions/${extension}`))?.[1] ?? '';
  const post = (path: string, fields: Record<string, string> = {}) =>
    s.request(path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf, ...fields }).toString(),
    });
  return { cookie, csrf, get, text, post };
}

const ID = 'acme.list';

describe('marketplace website', () => {
  it('shows only approved extensions, and lets a signed-in person review one', async () => {
    const { market, devAccounts } = s.server.deps;
    const devId = (await devAccounts.register('Dev', 'dev@example.com', 'correct horse')) ?? '';
    const dev = { userId: devId, isAdmin: false };
    await market.claim(dev, 'acme');
    await market.upload(dev, extensionPackage(ID, '1.0.0', { displayName: '<script>x</script>' }));

    expect((await s.request(`/extensions/${ID}`)).status).toBe(404);
    expect((await s.request(`/extensions/package/${ID}/1.0.0`)).status).toBe(404);
    expect(await (await s.request('/extensions')).text()).not.toContain(ID);

    await market.approve(ID, '1.0.0');
    const open = await (await s.request('/extensions?q=acme')).text();
    expect(open).toContain(`/extensions/${ID}`);
    expect(open).not.toContain('<script>x</script>');
    expect((await s.request(`/extensions/package/${ID}/1.0.0`)).status).toBe(200);

    const reader = await browser('reader@example.com', ID);
    await reader.post(`/extensions/${ID}/review`, { stars: '4', text: 'Handy' });
    expect(await reader.text(`/extensions/${ID}`)).toContain('Handy');
    expect((await reader.post(`/extensions/${ID}/review`, { stars: '9' })).status).toBe(400);
    await reader.post(`/extensions/${ID}/review/delete`);
    expect(await reader.text(`/extensions/${ID}`)).not.toContain('Handy');

    await market.revoke(ID, null, 'Bad');
    expect((await s.request(`/extensions/${ID}`)).status).toBe(404);
  });

  it('sends publishers to the developer pages, and has no admin controls of its own', async () => {
    // The old store address is gone, and the catalogue has no admin or publish pages of its own.
    for (const gone of ['/store', '/store/x/' + ID, '/extensions/admin/x/y/z']) {
      expect((await s.request(gone)).status, gone).toBe(404);
    }
  });

  it('refuses forms from elsewhere, and signing out ends the session', async () => {
    const { market, devAccounts } = s.server.deps;
    const devId = (await devAccounts.list(10)).find((d) => d.email === 'dev@example.com')?.id ?? '';
    await market.upload({ userId: devId, isAdmin: false }, extensionPackage(ID, '2.0.0'));
    await market.approve(ID, '2.0.0');
    const user = await browser('forms@example.com', ID);
    const forged = await s.request(`/extensions/${ID}/review`, {
      method: 'POST',
      headers: { cookie: user.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'stars=5',
    });
    expect(forged.status).toBe(403);
    const anonymous = await s.form(`/extensions/${ID}/review`, { stars: '5' });
    expect(anonymous.status).toBe(401);
    expect((await user.post('/extensions/sign-out')).status).toBe(303);
    expect((await user.post(`/extensions/${ID}/review`, { stars: '5' })).status).toBe(401);
  });
});
