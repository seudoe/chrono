/**
 * /admin: an email box, a code, and one page for an hour. Nothing on the site links here.
 * The reply to an email says whether it is on the list, and why a code could not be sent.
 */
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { ADMIN_SESSION_MS, type AdminSession } from '../admins.js';
import { hashToken } from '../auth.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { log } from '../log.js';
import { MailError } from '../mail.js';
import { adminDashboard, adminLoginPage, type AdminData } from './adminPages.js';

const COOKIE = 'synqroy_admin';
const Email = z
  .email()
  .max(254)
  .transform((v) => v.trim().toLowerCase());
const Code = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

const field = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function adminRoutes(deps: Deps): Hono<Env> {
  const { admins, audit, config, devAccounts, devs, limit, market } = deps;
  const app = new Hono<Env>();
  const cookie = {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/admin',
    secure: config.publicUrl.startsWith('https:'),
    maxAge: ADMIN_SESSION_MS / 1000,
  } as const;

  app.use('*', maxBody(16 * 1024));
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        styleSrc: ["'self'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'"],
        fontSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    }),
  );
  app.use('*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex, nofollow');
  });
  app.onError((error, c) => {
    if (!(error instanceof ApiError)) throw error;
    return c.html(adminLoginPage('email', '', error.message), error.status);
  });

  const sessionOf = (token: string | undefined): Promise<AdminSession | undefined> =>
    token === undefined ? Promise.resolve(undefined) : admins.session(token);

  app.get('/', async (c) => {
    const session = await sessionOf(getCookie(c, COOKIE));
    if (session !== undefined) return c.redirect(`/admin/${session.username}`, 302);
    return c.html(adminLoginPage('email'));
  });

  app.post('/code', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email));
    const refuse = (status: 400 | 403 | 500 | 502, why: string) =>
      c.html(adminLoginPage('email', '', why), status);
    if (!email.success) return refuse(400, 'Enter a valid email address.');
    limit('admin-code', 30, 3_600_000);
    limit(`admin-code:${email.data}`, 5, 600_000);
    try {
      if (!(await admins.sendCode(email.data))) {
        return await refuse(403, 'That address is not allowed to sign in here.');
      }
    } catch (error) {
      if (error instanceof MailError) {
        return refuse(502, `The code could not be sent: ${error.message}`);
      }
      log('An admin code could not be made:', error);
      return refuse(500, 'Server error: the code could not be made. See the server’s log.');
    }
    return c.html(adminLoginPage('code', email.data));
  });

  app.post('/verify', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email));
    const code = Code.safeParse(field(form.otp));
    limit('admin-verify', 60, 3_600_000);
    if (!email.success || !code.success) {
      return c.html(adminLoginPage('code', field(form.email), 'That code did not work.'), 400);
    }
    limit(`admin-verify:${email.data}`, 10, 600_000);
    const signedIn = await admins.verify(email.data, code.data);
    if (signedIn === undefined) {
      return c.html(adminLoginPage('code', email.data, 'That code did not work.'), 400);
    }
    await audit.write(signedIn.session.email, 'admin.signin');
    setCookie(c, COOKIE, signedIn.token, cookie);
    return c.redirect(`/admin/${signedIn.session.username}`, 303);
  });

  const dataFor = async (session: AdminSession, token: string): Promise<AdminData> => {
    const accounts = await devAccounts.list(200);
    const waiting = [];
    for (const v of await market.waiting()) {
      waiting.push({
        version: v,
        current: await market.current(v.id),
        publisher: v.id.split('.')[0] ?? '',
      });
    }
    const developers = [];
    for (const d of accounts) {
      developers.push({
        ...d,
        publisher: await market.publisherOf(d.id),
        extensions: new Set((await market.mine(d.id)).map((v) => v.id)).size,
        ban: await devs.banOf(d.id),
      });
    }
    return {
      email: session.email,
      username: session.username,
      csrf: hashToken(`csrf:${token}`),
      endsAt: `${new Date(session.expiresAt).toISOString().slice(11, 16)} UTC`,
      waiting,
      published: await market.search('', '', 'newest'),
      developers,
      reviews: await market.recentReviews(30),
      activity: await audit.recent(25),
    };
  };

  /** Who is signed in, or the way back to the box. */
  const current = async (
    c: Context<Env>,
  ): Promise<{ session: AdminSession; token: string } | undefined> => {
    const token = getCookie(c, COOKIE);
    const session = await sessionOf(token);
    return token === undefined || session === undefined ? undefined : { session, token };
  };

  app.get('/package/:id/:version', async (c) => {
    if ((await current(c)) === undefined) return c.redirect('/admin', 302);
    const { id, version } = c.req.param();
    const data = await market.package({ userId: 'admin', isAdmin: true }, id, version);
    return c.body(new Uint8Array(data), 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${id}-${version}.chx"`,
    });
  });

  app.get('/:username', async (c) => {
    const here = await current(c);
    // Another admin's page, or none: back to the box, with no hint which.
    if (here?.session.username !== c.req.param('username')) return c.redirect('/admin', 302);
    return c.html(adminDashboard(await dataFor(here.session, here.token)));
  });

  /** One thing an admin does: checked, done, written down, and the page shown again. */
  const act = (
    path: string,
    run: (
      form: Record<string, unknown>,
      by: string,
    ) => Promise<{ action: string; target?: string; reason?: string }>,
  ): void => {
    app.post(path, async (c) => {
      const here = await current(c);
      if (here === undefined) return c.redirect('/admin', 302);
      const form = await c.req.parseBody();
      if (form.csrf !== hashToken(`csrf:${here.token}`)) {
        throw new ApiError(403, 'FORBIDDEN', 'Reload the page and try again.');
      }
      limit(`admin:${here.session.adminId}`, 120, 60_000);
      try {
        const done = await run(form, here.session.email);
        await audit.write(here.session.email, done.action, done.target, done.reason);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return c.html(adminDashboard(await dataFor(here.session, here.token), error.message), 400);
      }
      return c.redirect(`/admin/${here.session.username}`, 303);
    });
  };

  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  act('/approve', async (f) => {
    await market.approve(text(f.id), text(f.version));
    return { action: 'extension.approve', target: `${text(f.id)} ${text(f.version)}` };
  });
  act('/reject', async (f) => {
    await market.reject(text(f.id), text(f.version), text(f.reason));
    return {
      action: 'extension.reject',
      target: `${text(f.id)} ${text(f.version)}`,
      reason: text(f.reason),
    };
  });
  act('/revoke', async (f) => {
    await market.revoke(text(f.id), null, text(f.reason));
    return { action: 'extension.revoke', target: text(f.id), reason: text(f.reason) };
  });
  act('/ban', async (f, by) => {
    const dev = text(f.dev);
    if ((await devAccounts.list(10_000)).every((d) => d.id !== dev)) {
      throw new ApiError(404, 'NOT_FOUND', 'No such developer.');
    }
    await devs.ban(dev, text(f.reason), by);
    await market.removeDeveloper(dev, 'The developer was banned.');
    return { action: 'developer.ban', target: dev, reason: text(f.reason) };
  });
  act('/unban', async (f) => {
    await devs.unban(text(f.dev));
    return { action: 'developer.unban', target: text(f.dev) };
  });
  act('/review/remove', async (f) => {
    await market.removeReviewByKey(text(f.id), text(f.key));
    return { action: 'review.remove', target: text(f.id) };
  });

  app.post('/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token !== undefined) await admins.end(token);
    deleteCookie(c, COOKIE, { path: '/admin' });
    return c.redirect('/admin', 303);
  });

  return app;
}
