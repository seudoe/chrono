import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Instant, Item } from '@kalends/core';
import { builder, item } from '../test/fixtures.js';
import { startServer } from '../test/harness.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  const web = mkdtempSync(join(tmpdir(), 'kalends-web-'));
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<title>Kalends calendar</title>');
  s = await startServer({}, { webDir: web });
});
afterAll(async () => {
  await s.stop();
});

const cookieOf = (r: Response): string => r.headers.getSetCookie()[0]?.split(';')[0] ?? '';
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';

function tab(cookie: string) {
  const get = (path: string) => s.request(path, { headers: { cookie }, redirect: 'manual' });
  const post = (path: string, fields: Record<string, string>) =>
    s.request(path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
  return { get, post };
}

async function register(name: string, email: string) {
  const r = await s.form('/user/register', { name, email, password: 'correct horse battery' });
  expect(r.status).toBe(303);
  return {
    cookie: cookieOf(r),
    username: (r.headers.get('location') ?? '').split('/').pop() ?? '',
  };
}

describe('the people pages', () => {
  let pat: { cookie: string; username: string };
  let csrf = '';

  it('has a plain landing page and a login page with tabs', async () => {
    const landing = await (await s.request('/user')).text();
    expect(landing).toContain('/user/login');
    expect(landing.toLowerCase()).not.toContain('sdk');
    const login = await (await s.request('/user/login')).text();
    expect(login).toContain('/user/login?view=register');
    expect(login).toContain('name="password"');
  });

  it('registers, signs in with the cookie, and gives a username from the email', async () => {
    pat = await register('Pat', 'pat@example.com');
    expect(pat.username).toBe('pat');
    const again = await s.form('/user/register', {
      name: 'Pat',
      email: 'pat@example.com',
      password: 'correct horse battery',
    });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('already has an account');
    const other = await register('Other Pat', 'pat@elsewhere.example');
    expect(other.username).toBe('pat2');

    const set = (
      await s.form('/user/login', { email: 'pat@example.com', password: 'correct horse battery' })
    ).headers.getSetCookie()[0];
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    const wrong = await s.form('/user/login', {
      email: 'pat@example.com',
      password: 'nope nope nope',
    });
    expect(wrong.status).toBe(400);
  });

  it('shows the dashboard, extensions and settings only to their owner', async () => {
    const t = tab(pat.cookie);
    expect(await (await t.get('/user/pat')).text()).toContain('Open your calendar');
    expect((await t.get('/user/pat/extensions')).status).toBe(200);
    const settings = await (await t.get('/user/pat/account-settings')).text();
    csrf = csrfOf(settings);
    expect(csrf).not.toBe('');
    expect((await t.get('/user/pat2')).status).toBe(404);
    const stranger = await s.request('/user/pat', { redirect: 'manual' });
    expect(stranger.headers.get('location')).toBe('/user/login');
  });

  it('keeps each kind of account on its own cookie', async () => {
    expect((await tab(pat.cookie).get('/dev/pat')).headers.get('location')).toBe('/dev/login');
    expect((await tab(pat.cookie).get('/admin/pat')).headers.get('location')).toBe('/admin');
  });

  it('serves the web app on the calendar address, only to its owner', async () => {
    const t = tab(pat.cookie);
    const mine = await t.get('/user/pat/calendar?event=abc');
    expect(mine.status).toBe(200);
    expect(await mine.text()).toContain('Kalends calendar');
    expect(mine.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect((await t.get('/user/pat2/calendar')).status).toBe(404);
    const out = await s.request('/user/pat/calendar', { redirect: 'manual' });
    expect(out.headers.get('location')).toBe('/user/login');
    // The web app has no address of its own any more.
    expect((await t.get('/app?event=abc')).status).toBe(404);
  });

  it('signs the web app in without asking again, but never an app on a computer', async () => {
    const query = (redirect: string) => {
      const verifier = randomBytes(32).toString('base64url');
      return new URLSearchParams({
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        state: 'state-123456',
        redirect_uri: redirect,
        device_name: 'Chrome (web)',
        platform: 'web',
      }).toString();
    };
    const own = `${s.server.deps.config.publicUrl}/callback`;
    const web = await tab(pat.cookie).get(`/v1/desktop/authorize?${query(own)}`);
    expect(web.status).toBe(302);
    expect(web.headers.get('location')).toContain(`${own}?code=`);
    // The same cookie opens the page, not the code, for an app on the person's machine.
    const app = await tab(pat.cookie).get(
      `/v1/desktop/authorize?${query('http://127.0.0.1:5555/callback')}`,
    );
    expect(app.status).toBe(200);
    // Without the cookie the web app gets the sign-in page too.
    const none = await s.request(`/v1/desktop/authorize?${query(own)}`);
    expect(none.status).toBe(200);
    const elsewhere = await tab(pat.cookie).get(
      `/v1/desktop/authorize?${query('https://evil.example/callback')}`,
    );
    expect(elsewhere.status).toBe(400);
  });

  it('logs in by emailed code and resets a password', async () => {
    const sent = await s.form('/user/code', { email: 'coder@example.com' });
    expect(await sent.text()).toContain('name="otp"');
    const done = await s.form('/user/verify', {
      email: 'coder@example.com',
      otp: s.codes.get('coder@example.com') ?? '',
    });
    expect(done.status).toBe(303);
    expect(
      (await s.form('/user/verify', { email: 'coder@example.com', otp: '000000' })).status,
    ).toBe(400);

    await s.form('/user/forgot', { email: 'pat@example.com' });
    const short = await s.form('/user/reset', {
      email: 'pat@example.com',
      otp: s.codes.get('pat@example.com') ?? '',
      password: 'short',
    });
    expect(short.status).toBe(400);
    const reset = await s.form('/user/reset', {
      email: 'pat@example.com',
      otp: s.codes.get('pat@example.com') ?? '',
      password: 'a brand new password',
    });
    expect(reset.status).toBe(303);
    const old = await s.form('/user/login', {
      email: 'pat@example.com',
      password: 'correct horse battery',
    });
    expect(old.status).toBe(400);
  });

  it('renames, lists devices, exports, and refuses forms without the page token', async () => {
    const t = tab(pat.cookie);
    expect(
      (await t.post('/user/pat/account-settings/name', { csrf: 'wrong', name: 'X' })).status,
    ).toBe(403);
    expect(
      (await t.post('/user/pat/account-settings/name', { csrf, name: 'Patricia' })).status,
    ).toBe(303);
    expect(await (await t.get('/user/pat')).text()).toContain('Hello, Patricia');
    expect((await t.post('/user/pat/account-settings/name', { csrf, name: '' })).status).toBe(400);

    const device = await s.signIn('pat@example.com', 'Phone', 'a brand new password');
    expect(await (await t.get('/user/pat/account-settings')).text()).toContain('Phone');
    const id = device.deviceId;
    expect((await t.post('/user/pat/account-settings/device', { csrf, id })).status).toBe(303);
    expect(await (await t.get('/user/pat/account-settings')).text()).not.toContain('Phone');

    const file = await t.get('/user/pat/account-settings/export');
    expect(file.headers.get('content-disposition')).toContain('kalends-export.json');
    expect(((await file.json()) as { email: string }).email).toBe('pat@example.com');
  });

  it('signs out of the website, and deletes an account only on its email', async () => {
    const t = tab(pat.cookie);
    expect(
      (await t.post('/user/pat/account-settings/delete', { csrf, confirm: 'nope' })).status,
    ).toBe(400);
    expect((await t.post('/user/logout', { csrf })).status).toBe(303);
    expect((await t.get('/user/pat')).headers.get('location')).toBe('/user/login');

    const second = await register('Quinn', 'quinn@example.com');
    const q = tab(second.cookie);
    const token = csrfOf(await (await q.get('/user/quinn/account-settings')).text());
    expect(
      (
        await q.post('/user/quinn/account-settings/delete', {
          csrf: token,
          confirm: 'quinn@example.com',
        })
      ).status,
    ).toBe(303);
    expect((await q.get('/user/quinn')).headers.get('location')).toBe('/user/login');
    const back = await s.form('/user/login', {
      email: 'quinn@example.com',
      password: 'correct horse battery',
    });
    expect(back.status).toBe(400);
  });
});

describe('the home page and where login leads', () => {
  it('shows what is coming up, with links that open the event', async () => {
    const riley = await register('Riley', 'riley@example.com');
    const device = await s.signIn('riley@example.com', 'Laptop', 'correct horse battery');
    const soon = item({
      title: 'Dentist',
      temporal: {
        shape: 'interval',
        start: '2026-06-03T09:00:00Z' as Instant,
        end: '2026-06-03T10:30:00Z' as Instant,
        startZone: 'UTC',
        endZone: 'UTC',
      } as Item['temporal'],
    });
    const later = item({
      title: 'Far away',
      temporal: {
        shape: 'moment',
        at: '2026-08-01T09:00:00Z' as Instant,
        zone: 'UTC',
      } as Item['temporal'],
    });
    const repeating = item({
      title: 'Standup',
      recurrence: { kind: 'rule', rrule: 'FREQ=DAILY' },
      temporal: {
        shape: 'moment',
        at: '2026-06-02T09:00:00Z' as Instant,
        zone: 'UTC',
      } as Item['temporal'],
    });
    const ops = [soon, later, repeating].map((i) => builder().createItem(i));
    await device.call('POST', '/v1/sync/push', { ops });

    const page = await (await tab(riley.cookie).get('/user/riley')).text();
    expect(page).toContain('Dentist');
    expect(page).toContain(`/user/riley/calendar?event=${soon.id}`);
    expect(page).toContain('Wed 3 Jun, 09:00');
    expect(page).toContain('<strong>1.5</strong>hours booked this week');
    expect(page).not.toContain('Far away');
    expect(page).not.toContain('Standup');
    expect(page).toContain('Laptop');
  });

  it('sends a person back to the store after logging in, and nowhere else', async () => {
    const good = await s.form('/user/login', {
      email: 'riley@example.com',
      password: 'correct horse battery',
      next: '/extensions/acme.list',
    });
    expect(good.headers.get('location')).toBe('/extensions/acme.list');
    for (const next of [
      'https://evil.example',
      '//evil.example',
      '/dev/riley',
      '/extensions/../v1',
    ]) {
      const r = await s.form('/user/login', {
        email: 'riley@example.com',
        password: 'correct horse battery',
        next,
      });
      expect(r.headers.get('location'), next).toBe('/user/riley');
    }
    expect(await (await s.request('/user/login?next=/extensions')).text()).toContain('name="next"');
    expect(await (await s.request('/user/login?next=https://evil.example')).text()).not.toContain(
      'evil.example',
    );
  });
});

describe('the pages are written as real markup', () => {
  it('never shows an attribute as text, and marks the page you are on', async () => {
    const riley = await register('Rae', 'rae@example.com');
    const dev = await s.form('/dev/register', {
      name: 'Dee',
      email: 'dee@example.com',
      password: 'correct horse battery',
    });
    const devCookie = dev.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const pages: [string, string | undefined][] = [
      ['/user', undefined],
      ['/user/login', undefined],
      ['/user/login?view=register', undefined],
      ['/user/login?view=code', undefined],
      ['/dev', undefined],
      ['/dev/login', undefined],
      ['/dev/login?tab=register', undefined],
      ['/extensions', undefined],
      ['/download', undefined],
      ['/dev/docs/getting-started', undefined],
      ['/user/rae', riley.cookie],
      ['/user/rae/extensions', riley.cookie],
      ['/user/rae/account-settings', riley.cookie],
      ['/dev/dee', devCookie],
      ['/dev/dee/extensions', devCookie],
      ['/dev/dee/settings', devCookie],
    ];
    for (const [path, cookie] of pages) {
      const res = await s.request(path, cookie === undefined ? {} : { headers: { cookie } });
      expect(res.status, path).toBe(200);
      const text = await res.text();
      expect(text, path).not.toMatch(/=&quot;/);
      expect(text, path).toMatch(/aria-current="page"|<h1/);
    }
    // A password box hides what is typed, and the side navigation shows the current page.
    const login = await (await s.request('/user/login')).text();
    expect(login).toContain('type="password"');
    expect(login).toContain('type="email"');
    const home = await (await tab(riley.cookie).get('/user/rae')).text();
    expect(home).toMatch(/href="\/user\/rae"\s+aria-current="page"/);
    const tabs = await (await s.request('/dev/login?tab=register')).text();
    expect(tabs).toMatch(/aria-current="page"\s*>\s*Register/);
  });
});

describe('signing in with another service', () => {
  it('offers each side its own services and sends them to the right redirect address', async () => {
    const keys = {
      KALENDS_PUBLIC_URL: 'https://kalends.test',
      GOOGLE_CLIENT_ID: 'gid',
      GOOGLE_CLIENT_SECRET: 'gsecret',
      GITHUB_CLIENT_ID: 'hid',
      GITHUB_CLIENT_SECRET: 'hsecret',
      LINKEDIN_CLIENT_ID: 'lid',
      LINKEDIN_CLIENT_SECRET: 'lsecret',
    };
    const social = await startServer(keys);
    try {
      const people = await (await social.request('/user/login')).text();
      expect(people).toContain('/user/social/google');
      expect(people).toContain('/user/social/linkedin');
      expect(people).not.toContain('/user/social/github');
      const devs = await (await social.request('/dev/login')).text();
      expect(devs).toContain('/dev/social/google');
      expect(devs).toContain('/dev/social/github');
      expect(devs).not.toContain('/dev/social/linkedin');
      // The return address after the store login travels with the buttons.
      const kept = await (await social.request('/user/login?next=/extensions')).text();
      expect(kept).toContain('/user/social/google?next=%2Fextensions');

      const expected: [string, string, string][] = [
        ['/user/social/google', 'accounts.google.com', '/api/auth/user/callback/google'],
        ['/user/social/linkedin', 'linkedin.com', '/api/auth/user/callback/linkedin'],
        ['/dev/social/google', 'accounts.google.com', '/api/auth/dev/callback/google'],
        ['/dev/social/github', 'github.com', '/api/auth/dev/callback/github'],
      ];
      for (const [path, host, callback] of expected) {
        const res = await social.request(path);
        expect(res.status, path).toBe(302);
        const target = new URL(res.headers.get('location') ?? '');
        expect(target.host, path).toContain(host);
        expect(target.searchParams.get('redirect_uri'), path).toBe(
          `https://kalends.test${callback}`,
        );
        // The library's own cookie carries the side's name, so the two never collide.
        const cookie = res.headers.getSetCookie().join(';');
        expect(cookie, path).toContain(`kalends-${path.startsWith('/dev') ? 'dev' : 'user'}.state`);
      }
      for (const path of ['/user/social/github', '/dev/social/linkedin']) {
        expect((await social.request(path)).status, path).toBe(404);
      }
      // Coming back without a session from the service is an error, not a login.
      const back = await social.request('/user/continue?next=/extensions');
      expect(back.headers.get('location')).toBe('/user/login?error=social');
    } finally {
      await social.stop();
    }
  });
});
