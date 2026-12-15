/**
 * /user: where people sign in on the website, see their dashboard, and open the calendar in the
 * browser. Its own accounts and its own cookie, which only these pages (and the web app's
 * sign-in) honour.
 */
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { except } from 'hono/combine';
import { secureHeaders } from 'hono/secure-headers';
import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { hashToken } from '../auth.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { PERSON_COOKIE, PERSON_SESSION_MS } from '../people.js';
import {
  extensionsPage,
  homeBody,
  type InstalledRow,
  settingsPage,
  userLanding,
  userLoginPage,
  userNotFound,
  type LoginView,
  type UserViewer,
} from './userPages.js';

const Email = z.email().max(254);
const field = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const MIN_PASSWORD = 8;
const CALENDAR = /^\/user\/[^/]+\/calendar$/;

interface Signed {
  readonly viewer: UserViewer;
  readonly userId: string;
  readonly token: string;
}

/** `/app`, the web app's old address: on to the person's own calendar, or to log in. */
export function appRedirect(deps: Deps): (c: Context<Env>) => Promise<Response> {
  return async (c) => {
    const token = getCookie(c, PERSON_COOKIE);
    const userId = token === undefined ? undefined : deps.people.session(token);
    if (userId === undefined) return c.redirect('/user/login', 302);
    const search = new URL(c.req.url).search;
    return c.redirect(`/user/${await deps.accounts.username(userId)}/calendar${search}`, 302);
  };
}

export function userRoutes(deps: Deps): Hono<Env> {
  const { accounts, people, config, limit, userData, now } = deps;
  const app = new Hono<Env>();
  const cookie = {
    httpOnly: true,
    sameSite: 'Lax',
    // The web app's sign-in is under /v1, so the cookie goes everywhere on this address.
    path: '/',
    secure: config.publicUrl.startsWith('https:'),
  } as const;

  const secure = secureHeaders({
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
  });
  // The calendar itself is the web app, which brings its own, stricter, headers.
  app.use(
    '*',
    except(
      (c) => CALENDAR.test(c.req.path),
      secure,
      async (c, next) => {
        await next();
        c.header('cache-control', 'no-store');
      },
    ),
  );
  app.use('*', maxBody(64 * 1024));
  app.onError((error, c) => {
    if (!(error instanceof ApiError)) throw error;
    return c.html(userLoginPage('login', [], error.message), error.status);
  });

  const signedIn = async (c: Context<Env>): Promise<Signed | undefined> => {
    const token = getCookie(c, PERSON_COOKIE);
    if (token === undefined) return undefined;
    const userId = people.session(token);
    if (userId === undefined) return undefined;
    const { email, name } = await accounts.profile(userId);
    if (email === '') return undefined;
    return {
      userId,
      token,
      viewer: {
        email,
        name,
        username: await accounts.username(userId),
        csrf: hashToken(`csrf:${token}`),
      },
    };
  };

  /** Where to go after logging in: only a page of the store, never off this site. */
  const safeNext = (v: unknown): string | undefined => {
    const next = typeof v === 'string' ? v : '';
    return /^\/store(\/[A-Za-z0-9._~%/-]*)?$/.test(next) && !next.includes('..') ? next : undefined;
  };

  const begin = async (c: Context<Env>, userId: string, next?: string): Promise<Response> => {
    setCookie(c, PERSON_COOKIE, people.startSession(userId), {
      ...cookie,
      maxAge: PERSON_SESSION_MS / 1000,
    });
    return c.redirect(next ?? `/user/${await accounts.username(userId)}`, 303);
  };

  // ---- before signing in ------------------------------------------------------------------

  app.get('/', async (c) => c.html(userLanding((await signedIn(c))?.viewer.username)));

  const VIEWS: readonly LoginView[] = ['login', 'register', 'code', 'forgot'];
  app.get('/login', async (c) => {
    const here = await signedIn(c);
    if (here !== undefined) return c.redirect(`/user/${here.viewer.username}`, 302);
    const asked = c.req.query('view') as LoginView;
    const error = c.req.query('error') === 'social' ? 'That sign-in did not work.' : undefined;
    return c.html(
      userLoginPage(VIEWS.includes(asked) ? asked : 'login', accounts.socialProviders, error, {
        next: safeNext(c.req.query('next')),
      }),
    );
  });

  const page = (
    c: Context<Env>,
    view: LoginView,
    status: 200 | 400,
    error?: string,
    values?: { name?: string; email?: string; next?: string | undefined },
  ) => c.html(userLoginPage(view, accounts.socialProviders, error, values), status);

  app.post('/login', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email).toLowerCase());
    const password = typeof form.password === 'string' ? form.password : '';
    limit('user-login', 120, 3_600_000);
    const fail = () =>
      page(c, 'login', 400, 'Wrong email or password.', {
        email: field(form.email),
        next: safeNext(form.next),
      });
    if (!email.success || password === '') return fail();
    limit(`user-login:${email.data}`, 10, 600_000);
    const userId = await accounts.checkPassword(email.data, password);
    return userId === undefined ? fail() : begin(c, userId, safeNext(form.next));
  });

  app.post('/register', async (c) => {
    const form = await c.req.parseBody();
    const name = field(form.name);
    const email = Email.safeParse(field(form.email).toLowerCase());
    const password = typeof form.password === 'string' ? form.password : '';
    limit('user-register', 30, 3_600_000);
    const values = { name, email: field(form.email), next: safeNext(form.next) };
    if (name === '' || name.length > 80)
      return page(c, 'register', 400, 'Enter your name.', values);
    if (!email.success) return page(c, 'register', 400, 'Enter a valid email address.', values);
    if (password.length < MIN_PASSWORD || password.length > 128) {
      const hint = `Use a password of at least ${String(MIN_PASSWORD)} characters.`;
      return page(c, 'register', 400, hint, values);
    }
    const userId = await accounts.register(name, email.data, password);
    if (userId === undefined) {
      return page(
        c,
        'register',
        400,
        'That address already has an account. Log in instead.',
        values,
      );
    }
    return begin(c, userId, values.next);
  });

  app.post('/code', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email).toLowerCase());
    if (!email.success) return page(c, 'code', 400, 'Enter a valid email address.');
    limit(`otp:${email.data}`, 5, 10 * 60_000);
    limit('otp', 100, 10 * 60_000);
    await accounts.sendCode(email.data);
    return page(c, 'verify', 200, undefined, { email: email.data, next: safeNext(form.next) });
  });

  app.post('/verify', async (c) => {
    const form = await c.req.parseBody();
    const email = field(form.email).toLowerCase();
    limit(`verify:${email}`, 10, 10 * 60_000);
    const userId = await accounts.verifyCode(email, field(form.otp));
    if (userId === undefined) {
      return page(c, 'verify', 400, 'That code is wrong or expired. Start again for a new one.', {
        email,
        next: safeNext(form.next),
      });
    }
    return begin(c, userId, safeNext(form.next));
  });

  app.post('/forgot', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email).toLowerCase());
    if (!email.success) return page(c, 'forgot', 400, 'Enter a valid email address.');
    limit(`otp:${email.data}`, 5, 10 * 60_000);
    limit('otp', 100, 10 * 60_000);
    await accounts.sendResetCode(email.data);
    return page(c, 'reset', 200, undefined, { email: email.data });
  });

  app.post('/reset', async (c) => {
    const form = await c.req.parseBody();
    const email = field(form.email).toLowerCase();
    limit(`verify:${email}`, 10, 10 * 60_000);
    const password = typeof form.password === 'string' ? form.password : '';
    if (password.length < MIN_PASSWORD || password.length > 128) {
      const hint = `Use a password of at least ${String(MIN_PASSWORD)} characters.`;
      return page(c, 'reset', 400, hint, { email });
    }
    const changed = await accounts.resetPassword(email, field(form.otp), password);
    const userId = changed ? await accounts.checkPassword(email, password) : undefined;
    if (userId === undefined)
      return page(c, 'reset', 400, 'That code is wrong or expired.', { email });
    return begin(c, userId);
  });

  app.get('/social/:provider', async (c) => {
    const provider = c.req.param('provider');
    if (!accounts.socialProviders.includes(provider)) {
      throw new ApiError(404, 'NOT_FOUND', 'That sign-in method is not set up.');
    }
    const response = await accounts.auth.api.signInSocial({
      body: {
        provider,
        callbackURL: `${config.publicUrl}/user/continue`,
        errorCallbackURL: `${config.publicUrl}/user/login?error=social`,
        disableRedirect: false,
      },
      asResponse: true,
    });
    const target = ((await response.clone().json()) as { url?: string }).url;
    if (target === undefined) throw new ApiError(503, 'UNAVAILABLE', 'Sign-in is not available.');
    for (const set of response.headers.getSetCookie())
      c.header('set-cookie', set, { append: true });
    return c.redirect(target, 302);
  });

  app.get('/continue', async (c) => {
    const session = await accounts.auth.api.getSession({ headers: c.req.raw.headers });
    if (session === null) return c.redirect('/user/login?error=social', 302);
    return begin(c, session.user.id);
  });

  app.post('/logout', async (c) => {
    const here = await signedIn(c);
    const form = await c.req.parseBody();
    if (here !== undefined && form.csrf === here.viewer.csrf) people.endSession(here.token);
    deleteCookie(c, PERSON_COOKIE, { path: '/' });
    return c.redirect('/user', 303);
  });

  // ---- signed in --------------------------------------------------------------------------

  /** The signed-in person for a page of their own; anyone else is sent to log in or told no. */
  const mine = async (c: Context<Env>): Promise<Signed | Response> => {
    const here = await signedIn(c);
    if (here === undefined) return c.redirect('/user/login', 302);
    if (here.viewer.username !== c.req.param('username')) {
      return c.html(userNotFound(here.viewer), 404);
    }
    return here;
  };

  /** A form from one of these pages, from the right person. */
  const sent = async (
    c: Context<Env>,
  ): Promise<{ here: Signed; form: Record<string, unknown> } | Response> => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const form = await c.req.parseBody();
    if (form.csrf !== here.viewer.csrf) {
      throw new ApiError(403, 'FORBIDDEN', 'Reload the page and try again.');
    }
    limit(`user:${here.userId}`, 60, 60_000);
    return { here, form };
  };

  // The calendar is the web app. Signed in as this person, the request goes on to serve it.
  app.get('/:username/calendar', async (c, next) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    await next();
    return undefined;
  });

  /** What each installed extension is called, from what the person's devices reported. */
  const installed = (userId: string): InstalledRow[] =>
    userData(userId)
      .installations()
      .map((i) => {
        const d = i.data as { name?: string; version?: string; enabled?: boolean };
        return {
          id: i.id,
          name: d.name ?? i.id,
          version: d.version ?? '',
          enabled: d.enabled !== false,
        };
      });

  app.get('/:username', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const data = userData(here.userId);
    const from = now();
    const upcoming = data.upcoming(from, from + 7 * 86_400_000, 200);
    const bookedMs = upcoming.reduce(
      (sum, e) => sum + (e.endMs === null ? 0 : e.endMs - e.startMs),
      0,
    );
    return c.html(
      homeBody(here.viewer, {
        upcoming: upcoming.slice(0, 8),
        bookedHours: Math.round(bookedMs / 360_000) / 10,
        extensions: installed(here.userId),
        devices: data.devices(),
      }),
    );
  });

  app.get('/:username/extensions', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const rows = installed(here.userId);
    return c.html(extensionsPage(here.viewer, rows));
  });

  const settings = (here: Signed, message: { error?: string; done?: string } = {}) =>
    settingsPage(here.viewer, userData(here.userId).devices(), message);

  app.get('/:username/account-settings', async (c) => {
    const here = await mine(c);
    return here instanceof Response ? here : c.html(settings(here));
  });

  app.post('/:username/account-settings/name', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    const name = field(form.name);
    if (name === '' || name.length > 80) {
      return c.html(settings(here, { error: 'Enter a name of up to 80 characters.' }), 400);
    }
    await accounts.rename(here.userId, name);
    return c.redirect(`/user/${here.viewer.username}/account-settings`, 303);
  });

  app.post('/:username/account-settings/device', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    userData(here.userId).revokeDevice(field(form.id), form.wipe === '1', now());
    return c.redirect(`/user/${here.viewer.username}/account-settings`, 303);
  });

  app.post('/:username/account-settings/sign-out-everywhere', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    people.endAll(got.here.userId);
    deleteCookie(c, PERSON_COOKIE, { path: '/' });
    return c.redirect('/user/login', 303);
  });

  app.get('/:username/account-settings/export', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    c.header('content-disposition', 'attachment; filename="kalends-export.json"');
    return c.json({
      exportedAt: new Date(now()).toISOString(),
      email: here.viewer.email,
      ...userData(here.userId).exportData(),
    });
  });

  app.post('/:username/account-settings/delete', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    if (field(form.confirm).toLowerCase() !== here.viewer.email) {
      return c.html(settings(here, { error: 'Type your email address to confirm.' }), 400);
    }
    userData(here.userId).deleteEverything();
    const folder = createHash('sha256').update(here.userId).digest('hex');
    await rm(join(config.dataDir, 'files', folder), { recursive: true, force: true });
    deps.market.forget(here.userId);
    people.endAll(here.userId);
    await accounts.remove(here.userId);
    deleteCookie(c, PERSON_COOKIE, { path: '/' });
    return c.redirect('/user', 303);
  });

  return app;
}
