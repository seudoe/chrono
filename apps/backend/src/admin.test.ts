import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer({ KALENDS_ADMIN_EMAILS: 'Boss@Example.com, second@example.com' });
});
afterAll(async () => {
  await s.stop();
});

const cookieOf = (r: Response): string => r.headers.getSetCookie()[0]?.split(';')[0] ?? '';

async function signIn(email = 'boss@example.com') {
  await s.form('/admin/code', { email });
  return s.form('/admin/verify', { email, otp: s.codes.get(email) ?? '' });
}

describe('the admin page', () => {
  it('is only a box for an email, and tells search engines to stay away', async () => {
    const r = await s.request('/admin');
    expect(r.status).toBe(200);
    expect(r.headers.get('x-robots-tag')).toContain('noindex');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.text()).toContain('name="email"');
  });

  it('answers the same for an address that is not listed, and sends it nothing', async () => {
    const listed = await (await s.form('/admin/code', { email: 'second@example.com' })).text();
    const stranger = await (await s.form('/admin/code', { email: 'stranger@example.com' })).text();
    const rubbish = await s.form('/admin/code', { email: 'not an email' });
    expect(s.codes.has('second@example.com')).toBe(true);
    expect(s.codes.has('stranger@example.com')).toBe(false);
    expect(stranger.replace('stranger@example.com', 'X')).toBe(
      listed.replace('second@example.com', 'X'),
    );
    expect(rubbish.status).toBe(200);
    const refused = await s.form('/admin/verify', { email: 'stranger@example.com', otp: '123456' });
    expect(refused.status).toBe(400);
  });

  it('signs a listed address in for one hour, on a page of its own, and writes it down', async () => {
    const done = await signIn();
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe('/admin/boss');
    const cookie = cookieOf(done);
    expect(done.headers.getSetCookie()[0]).toMatch(/HttpOnly/i);
    expect(done.headers.getSetCookie()[0]).toMatch(/SameSite=Strict/i);
    expect(done.headers.getSetCookie()[0]).toMatch(/Path=\/admin/i);

    const page = await s.request('/admin/boss', { headers: { cookie } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('boss@example.com');
    expect((await s.request('/admin', { headers: { cookie } })).headers.get('location')).toBe(
      '/admin/boss',
    );
    expect((await s.server.deps.audit.recent(1))[0]).toMatchObject({
      actor: 'boss@example.com',
      action: 'admin.signin',
    });

    s.clock.now += 3_599_000;
    expect((await s.request('/admin/boss', { headers: { cookie } })).status).toBe(200);
    s.clock.now += 2_000;
    const late = await s.request('/admin/boss', { headers: { cookie } });
    expect(late.status).toBe(302);
    expect(late.headers.get('location')).toBe('/admin');
  });

  it('keeps each admin to their own page', async () => {
    const mine = cookieOf(await signIn('boss@example.com'));
    const theirs = cookieOf(await signIn('second@example.com'));
    expect((await s.request('/admin/second', { headers: { cookie: mine } })).status).toBe(302);
    expect((await s.request('/admin/boss', { headers: { cookie: theirs } })).status).toBe(302);
    expect((await s.request('/admin/boss')).status).toBe(302);
    expect(
      (await s.request('/admin/boss', { headers: { cookie: 'kalends_admin=forged' } })).status,
    ).toBe(302);
  });

  it('refuses a wrong code, locks a code after five wrong ones, and never reuses one', async () => {
    await s.form('/admin/code', { email: 'boss@example.com' });
    const right = s.codes.get('boss@example.com') ?? '';
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect(
        (await s.form('/admin/verify', { email: 'boss@example.com', otp: wrong })).status,
      ).toBe(400);
    }
    expect((await s.form('/admin/verify', { email: 'boss@example.com', otp: right })).status).toBe(
      400,
    );

    await s.form('/admin/code', { email: 'boss@example.com' });
    const again = s.codes.get('boss@example.com') ?? '';
    expect((await s.form('/admin/verify', { email: 'boss@example.com', otp: again })).status).toBe(
      303,
    );
    expect((await s.form('/admin/verify', { email: 'boss@example.com', otp: again })).status).toBe(
      400,
    );
    expect((await s.form('/admin/verify', { email: 'boss@example.com', otp: 'abc' })).status).toBe(
      400,
    );
  });

  it('lets a code run out after ten minutes', async () => {
    await s.form('/admin/code', { email: 'boss@example.com' });
    const code = s.codes.get('boss@example.com') ?? '';
    s.clock.now += 601_000;
    expect((await s.form('/admin/verify', { email: 'boss@example.com', otp: code })).status).toBe(
      400,
    );
  });

  it('signs out when asked, and throttles asking for codes', async () => {
    const cookie = cookieOf(await signIn());
    const out = await s.request('/admin/logout', { method: 'POST', headers: { cookie } });
    expect(out.headers.get('location')).toBe('/admin');
    expect((await s.request('/admin/boss', { headers: { cookie } })).status).toBe(302);

    let last = 200;
    for (let i = 0; i < 8; i++)
      last = (await s.form('/admin/code', { email: 'boss@example.com' })).status;
    expect(last).toBe(429);
  });
});

describe('the three kinds of account', () => {
  it('keep the same email apart, with their own usernames', async () => {
    const { accounts, devAccounts } = s.server.deps;
    const person = await accounts.register('Pat', 'pat@example.com', 'correct horse');
    const developer = await devAccounts.register('Pat', 'pat@example.com', 'another horse');
    expect(person).toBeDefined();
    expect(developer).toBeDefined();
    expect(person).not.toBe(developer);
    expect(await accounts.checkPassword('pat@example.com', 'another horse')).toBeUndefined();
    expect(await devAccounts.checkPassword('pat@example.com', 'another horse')).toBe(developer);
    const name = await accounts.username(person ?? '');
    expect(name).toBe('pat');
    expect(await devAccounts.username(developer ?? '')).toBe('pat');
    expect(await accounts.userOfUsername('pat')).toBe(person);
    const other = await accounts.register('Pat', 'pat@other.org', 'correct horse');
    expect(await accounts.username(other ?? '')).toBe('pat2');
    expect(accounts.kind).toBe('user');
    expect(devAccounts.kind).toBe('dev');
  });
});
