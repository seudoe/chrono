import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';
import { ADMIN } from './auth.js';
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
async function browser(email: string, how: 'code' | 'password' | 'admin' = 'code') {
  const start = await s.request('/store/signin');
  const state = cookiesOf(start).chrono_store_state ?? '';
  const flow = new URL(start.headers.get('location') ?? '').searchParams.get('flow') ?? '';
  let done: Response;
  if (how === 'code') {
    await s.form('/v1/desktop/email', { flow, email });
    done = await s.form('/v1/desktop/verify', { flow, email, otp: s.codes.get(email) ?? '' });
  } else if (how === 'admin') {
    done = await s.form('/v1/desktop/password', { flow, email, password: ADMIN.password });
  } else {
    const password = 'correct horse';
    done = await s.form('/v1/desktop/register', { flow, email, password, name: 'Typed' });
  }
  const back = new URL(done.headers.get('location') ?? '');
  const landed = await s.request(back.pathname + back.search, {
    headers: { cookie: `chrono_store_state=${state}` },
  });
  const cookie = `chrono_store=${cookiesOf(landed).chrono_store ?? ''}`;

  const get = (path: string) => s.request(path, { headers: { cookie } });
  const text = async (path: string) => (await get(path)).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(await text('/store/publish'))?.[1] ?? '';
  const post = (path: string, fields: Record<string, string> = {}) =>
    s.request(path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf, ...fields }).toString(),
    });
  const upload = (data: Buffer) => {
    const form = new FormData();
    form.set('csrf', csrf);
    form.set('package', new File([new Uint8Array(data)], 'x.chx'));
    return s.request('/store/publish/upload', { method: 'POST', headers: { cookie }, body: form });
  };
  return { cookie, csrf, get, text, post, upload, back };
}

describe('marketplace website', () => {
  it('takes a publisher from sign-in to an approved, reviewable extension', async () => {
    const dev = await browser('dev@example.com');
    expect((await dev.post('/store/publish/name', { name: 'acme' })).status).toBe(200);
    const bad = await dev.upload(Buffer.from('nope'));
    expect(bad.status).toBe(400);
    const sent = await dev.upload(
      extensionPackage('acme.list', '1.0.0', { displayName: '<script>x</script>' }),
    );
    expect(await sent.text()).toContain('waiting for approval');
    expect(await (await dev.post('/store/publish/token')).text()).toContain('chrono login');
    expect((await dev.get('/store/admin')).status).toBe(403);

    const boss = await browser(ADMIN.email, 'admin');
    const queue = await boss.text('/store/admin');
    expect(queue).toContain('acme.list');
    expect(queue).not.toContain('<script>');
    expect((await boss.get('/store/package/acme.list/1.0.0')).status).toBe(200);
    expect((await s.request('/store/package/acme.list/1.0.0')).status).toBe(404);
    const done = await boss.post('/store/admin/approve', { id: 'acme.list', version: '1.0.0' });
    expect(done.status).toBe(303);

    const open = await (await s.request('/store?q=acme')).text();
    expect(open).toContain('/store/x/acme.list');
    expect((await s.request('/store/package/acme.list/1.0.0')).status).toBe(200);

    const reader = await browser('reader@example.com');
    await reader.post('/store/x/acme.list/review', { stars: '4', text: 'Handy' });
    expect(await reader.text('/store/x/acme.list')).toContain('Handy');
    expect((await reader.post('/store/x/acme.list/review', { stars: '9' })).status).toBe(400);
    await reader.post('/store/x/acme.list/review/delete');
    expect(await reader.text('/store/x/acme.list')).not.toContain('Handy');

    await dev.upload(extensionPackage('acme.list', '1.1.0'));
    await boss.post('/store/admin/reject', { id: 'acme.list', version: '1.1.0', reason: 'No' });
    expect(await dev.text('/store/publish')).toContain('rejected');
    await boss.post('/store/admin/revoke', { id: 'acme.list', reason: 'Bad' });
    expect((await s.request('/store/x/acme.list')).status).toBe(404);
  });

  it('lets the one admin in with the password and no other way', async () => {
    const start = await s.request('/store/signin');
    const flow = new URL(start.headers.get('location') ?? '').searchParams.get('flow') ?? '';
    const email = 'Admin@Gmail.com';
    const again = { flow, email, name: 'Other', password: 'another password' };
    expect((await s.form('/v1/desktop/register', again)).status).toBe(400);
    await s.form('/v1/desktop/email', { flow, email });
    await s.form('/v1/desktop/forgot', { flow, email });
    expect([...s.codes.keys()].map((k) => k.toLowerCase())).not.toContain(ADMIN.email);
    expect((await s.form('/v1/desktop/password', again)).status).toBe(401);
  });

  it('has no admin on a server that other computers can reach', async () => {
    const open = await startServer({ CHRONO_PUBLIC_URL: 'https://chrono.example.com' });
    try {
      expect((await open.signIn(ADMIN.email, 'Laptop', ADMIN.password)).userId).toBeUndefined();
    } finally {
      open.stop();
    }
  });

  it('refuses forms from elsewhere and sign-ins started elsewhere', async () => {
    const user = await browser('forms@example.com');
    const forged = await s.request('/store/publish/name', {
      method: 'POST',
      headers: { cookie: user.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=stolen',
    });
    expect(forged.status).toBe(403);
    const anonymous = await s.form('/store/publish/name', { name: 'nobody' });
    expect(anonymous.status).toBe(401);
    // A used code, and a link someone else started, give no session.
    const replay = await s.request(user.back.pathname + user.back.search);
    expect(replay.status).toBe(401);
    expect((await s.request('/store/publish')).status).toBe(302);

    expect((await user.post('/store/signout')).status).toBe(303);
    expect((await user.get('/store/publish')).status).toBe(302);
  });
});
