import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';
import { extensionPackage } from '../test/packages.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer({ KALENDS_ADMIN_EMAILS: 'boss@example.com' });
});
afterAll(async () => {
  await s.stop();
});

const cookieOf = (r: Response): string => r.headers.getSetCookie()[0]?.split(';')[0] ?? '';
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';

/** A signed-in browser tab on one side of the site. */
function tab(cookie: string) {
  const get = (path: string) => s.request(path, { headers: { cookie } });
  const post = (path: string, fields: Record<string, string>) =>
    s.request(path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
  return { get, post };
}

async function developer(name: string, email: string) {
  const r = await s.form('/dev/register', { name, email, password: 'correct horse battery' });
  expect(r.status).toBe(303);
  return {
    cookie: cookieOf(r),
    username: (r.headers.get('location') ?? '').split('/').pop() ?? '',
  };
}

async function admin() {
  await s.form('/admin/code', { email: 'boss@example.com' });
  const r = await s.form('/admin/verify', {
    email: 'boss@example.com',
    otp: s.codes.get('boss@example.com') ?? '',
  });
  const t = tab(cookieOf(r));
  const page = await (await t.get('/admin/boss')).text();
  return { ...t, csrf: csrfOf(page), page };
}

const upload = async (
  cookie: string,
  username: string,
  csrf: string,
  chx: Buffer,
): Promise<Response> => {
  const body = new FormData();
  body.set('csrf', csrf);
  body.set('package', new File([new Uint8Array(chx)], 'x.chx'));
  return s.request(`/dev/${username}/upload`, { method: 'POST', headers: { cookie }, body });
};

describe('developers and the admin', () => {
  let dev: { cookie: string; username: string };
  let csrf = '';

  it('lets a developer sign up, get a username and see only their own pages', async () => {
    dev = await developer('Dee', 'dee@example.com');
    expect(dev.username).toBe('dee');
    const t = tab(dev.cookie);
    const home = await t.get('/dev/dee');
    expect(home.status).toBe(200);
    csrf = csrfOf(await (await t.get('/dev/dee/settings')).text());
    expect(csrf).not.toBe('');
    // Someone else's address shows nothing of theirs, and no cookie means the sign-in page.
    expect((await t.get('/dev/someone-else')).status).toBe(404);
    const stranger = await s.request('/dev/dee');
    expect(stranger.headers.get('location')).toBe('/dev/login');
    // The same email as a person is a separate account.
    const person = await s.signIn('dee@example.com');
    const devId = (await s.server.deps.devAccounts.list(10)).find(
      (d) => d.email === 'dee@example.com',
    )?.id;
    expect(devId).toBeDefined();
    expect(person.userId).not.toBe(devId);
  });

  it('keeps people, developers and admins on their own cookies', async () => {
    const person = await s.form('/v1/desktop/email', { flow: 'x', email: 'p@example.com' });
    expect(person.status).toBeLessThan(500);
    // A developer cookie opens nothing under /admin, and an admin cookie opens nothing under /dev.
    expect((await tab(dev.cookie).get('/admin/dee')).headers.get('location')).toBe('/admin');
    const boss = await admin();
    expect((await boss.get('/dev/boss')).headers.get('location')).toBe('/dev/login');
  });

  it('claims a publisher name, uploads, and waits for approval', async () => {
    const t = tab(dev.cookie);
    expect((await t.post('/dev/dee/publisher', { csrf: 'wrong', name: 'dee' })).status).toBe(403);
    expect((await t.post('/dev/dee/publisher', { csrf, name: 'dee' })).status).toBe(303);
    const sent = await upload(dev.cookie, 'dee', csrf, extensionPackage('dee.notes', '1.0.0'));
    expect(await sent.text()).toContain('waiting for approval');
    expect(
      (await upload(dev.cookie, 'dee', 'wrong', extensionPackage('dee.notes', '1.1.0'))).status,
    ).toBe(403);
    expect(await (await s.request('/extensions')).text()).not.toContain('dee.notes');
    const mine = await (await t.get('/dev/dee/dee.notes')).text();
    expect(mine).toContain('manifest.json');
  });

  it('shows the admin what is waiting, and an approval puts it in the store and the log', async () => {
    const boss = await admin();
    expect(boss.page).toContain('dee.notes');
    expect(boss.page).toContain('dee@example.com');
    expect(
      (await boss.post('/admin/approve', { csrf: 'wrong', id: 'dee.notes', version: '1.0.0' }))
        .status,
    ).toBe(403);
    const done = await boss.post('/admin/approve', {
      csrf: boss.csrf,
      id: 'dee.notes',
      version: '1.0.0',
    });
    expect(done.status).toBe(303);
    expect(await (await s.request('/extensions')).text()).toContain('dee.notes');
    expect((await s.server.deps.audit.recent(1))[0]).toMatchObject({
      actor: 'boss@example.com',
      action: 'extension.approve',
    });
    expect((await boss.get('/admin/package/dee.notes/1.0.0')).status).toBe(200);
  });

  it('bans a developer: signed out, refused at sign-in, versions taken back, and undone on request', async () => {
    const boss = await admin();
    const id =
      (await s.server.deps.devAccounts.list(10)).find((d) => d.email === 'dee@example.com')?.id ??
      '';
    expect(
      (await boss.post('/admin/ban', { csrf: boss.csrf, dev: 'nobody', reason: 'x' })).status,
    ).toBe(400);
    const banned = await boss.post('/admin/ban', { csrf: boss.csrf, dev: id, reason: 'Spam' });
    expect(banned.status).toBe(303);

    expect((await tab(dev.cookie).get('/dev/dee')).headers.get('location')).toBe('/dev/login');
    const again = await s.form('/dev/login', {
      email: 'dee@example.com',
      password: 'correct horse battery',
    });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('suspended');
    expect(await (await s.request('/extensions')).text()).not.toContain('dee.notes');
    expect((await s.server.deps.audit.recent(1))[0]).toMatchObject({
      action: 'developer.ban',
      reason: 'Spam',
    });

    await boss.post('/admin/unban', { csrf: boss.csrf, dev: id });
    const back = await s.form('/dev/login', {
      email: 'dee@example.com',
      password: 'correct horse battery',
    });
    expect(back.status).toBe(303);
    // Unbanning does not bring the extension back by itself.
    expect(await (await s.request('/extensions')).text()).not.toContain('dee.notes');
  });

  it('does not send the admin page without a session, and ends it on sign-out', async () => {
    expect((await s.request('/admin/boss')).headers.get('location')).toBe('/admin');
    const boss = await admin();
    const out = await boss.post('/admin/logout', { csrf: boss.csrf });
    expect(out.status).toBeLessThan(400);
    expect((await boss.get('/admin/boss')).headers.get('location')).toBe('/admin');
  });
});
