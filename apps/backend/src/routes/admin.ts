/**
 * /admin: an email box, a code, and one page for an hour. Nothing on the site links here.
 * The reply to an email never says whether it is on the list.
 */
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { ADMIN_SESSION_MS } from '../admins.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { adminHomePage, adminLoginPage } from './adminPages.js';

const COOKIE = 'kalends_admin';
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
  const { admins, audit, config, limit } = deps;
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

  const sessionOf = (token: string | undefined) =>
    token === undefined ? undefined : admins.session(token);

  app.get('/', (c) => {
    const session = sessionOf(getCookie(c, COOKIE));
    if (session !== undefined) return c.redirect(`/admin/${session.username}`, 302);
    return c.html(adminLoginPage('email'));
  });

  app.post('/code', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email));
    // Whatever was typed, the answer is the same page.
    if (!email.success) return c.html(adminLoginPage('code', ''));
    limit('admin-code', 30, 3_600_000);
    limit(`admin-code:${email.data}`, 5, 600_000);
    await admins.sendCode(email.data);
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
    const signedIn = admins.verify(email.data, code.data);
    if (signedIn === undefined) {
      return c.html(adminLoginPage('code', email.data, 'That code did not work.'), 400);
    }
    audit.write(signedIn.session.email, 'admin.signin');
    setCookie(c, COOKIE, signedIn.token, cookie);
    return c.redirect(`/admin/${signedIn.session.username}`, 303);
  });

  app.get('/:username', (c) => {
    const session = sessionOf(getCookie(c, COOKIE));
    // Another admin's page, or none: back to the box, with no hint which.
    if (session?.username !== c.req.param('username')) return c.redirect('/admin', 302);
    const endsAt = new Date(session.expiresAt).toISOString().slice(11, 16);
    return c.html(adminHomePage(session.email, `${endsAt} UTC`));
  });

  app.post('/logout', (c) => {
    const token = getCookie(c, COOKIE);
    if (token !== undefined) admins.end(token);
    deleteCookie(c, COOKIE, { path: '/admin' });
    return c.redirect('/admin', 303);
  });

  return app;
}
