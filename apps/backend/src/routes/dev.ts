/**
 * /dev: where developers sign in, upload extensions and watch them through review. Its own
 * accounts and its own cookie, which only these pages honour.
 */
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { hashToken } from '../auth.js';
import { DEV_SESSION_MS } from '../devs.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { MAX_PACKAGE_BYTES, type Person } from '../market/market.js';
import {
  dashboardBody,
  devLanding,
  devLoginPage,
  extensionsBody,
  MIN_PASSWORD,
  notFoundBody,
  ownExtensionBody,
  publicExtensionBody,
  rowsOf,
  settingsBody,
  tokensBody,
  trustedBody,
  type DevViewer,
} from './devPages.js';

const COOKIE = 'kalends_dev';
const Email = z.email().max(254);
const field = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

interface Signed {
  readonly viewer: DevViewer;
  readonly devId: string;
  readonly token: string;
}

export function devRoutes(deps: Deps): Hono<Env> {
  const { devAccounts, devs, market, config, limit } = deps;
  const app = new Hono<Env>();
  const cookie = {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/dev',
    secure: config.publicUrl.startsWith('https:'),
  } as const;

  app.use('*', maxBody(MAX_PACKAGE_BYTES + 64 * 1024));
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
  });
  app.onError((error, c) => {
    if (!(error instanceof ApiError)) throw error;
    return c.html(devLoginPage('login', [], error.message), error.status);
  });

  const person = (devId: string): Person => ({ userId: devId, isAdmin: false });

  const signedIn = async (c: Context<Env>): Promise<Signed | undefined> => {
    const token = getCookie(c, COOKIE);
    if (token === undefined) return undefined;
    const devId = await devs.session(token);
    if (devId === undefined) return undefined;
    const { email, name } = await devAccounts.profile(devId);
    if (email === '') return undefined;
    return {
      devId,
      token,
      viewer: {
        email,
        name,
        username: await devAccounts.username(devId),
        csrf: hashToken(`csrf:${token}`),
      },
    };
  };

  const begin = async (c: Context<Env>, devId: string): Promise<Response> => {
    setCookie(c, COOKIE, await devs.startSession(devId), {
      ...cookie,
      maxAge: DEV_SESSION_MS / 1000,
    });
    return c.redirect(`/dev/${await devAccounts.username(devId)}`, 303);
  };

  // ---- before signing in ------------------------------------------------------------------

  app.get('/', async (c) => c.html(devLanding((await signedIn(c))?.viewer.username)));

  app.get('/login', async (c) => {
    const here = await signedIn(c);
    if (here !== undefined) return c.redirect(`/dev/${here.viewer.username}`, 302);
    const error = c.req.query('error') === 'social' ? 'That sign-in did not work.' : undefined;
    return c.html(
      devLoginPage(
        c.req.query('tab') === 'register' ? 'register' : 'login',
        devAccounts.socialProviders,
        error,
      ),
    );
  });

  app.post('/login', async (c) => {
    const form = await c.req.parseBody();
    const email = Email.safeParse(field(form.email));
    const password = typeof form.password === 'string' ? form.password : '';
    limit('dev-login', 120, 3_600_000);
    const fail = (message: string) =>
      c.html(
        devLoginPage('login', devAccounts.socialProviders, message, {
          email: field(form.email),
        }),
        400,
      );
    if (!email.success || password === '') return fail('Wrong email or password.');
    limit(`dev-login:${email.data.toLowerCase()}`, 10, 600_000);
    const devId = await devAccounts.checkPassword(email.data, password);
    if (devId === undefined) return fail('Wrong email or password.');
    if ((await devs.banOf(devId)) !== undefined) return fail('This account has been suspended.');
    return begin(c, devId);
  });

  app.post('/register', async (c) => {
    const form = await c.req.parseBody();
    const name = field(form.name);
    const email = Email.safeParse(field(form.email));
    const password = typeof form.password === 'string' ? form.password : '';
    limit('dev-register', 30, 3_600_000);
    const fail = (message: string) =>
      c.html(
        devLoginPage('register', devAccounts.socialProviders, message, {
          name,
          email: field(form.email),
        }),
        400,
      );
    if (name === '' || name.length > 80) return fail('Enter your name.');
    if (!email.success) return fail('Enter a valid email address.');
    if (password.length < MIN_PASSWORD || password.length > 128) {
      return fail(`Use a password of at least ${String(MIN_PASSWORD)} characters.`);
    }
    const devId = await devAccounts.register(name, email.data, password);
    if (devId === undefined) return fail('That address already has a developer account.');
    return begin(c, devId);
  });

  app.get('/social/:provider', async (c) => {
    const provider = c.req.param('provider');
    if (!devAccounts.socialProviders.includes(provider)) {
      throw new ApiError(404, 'NOT_FOUND', 'That sign-in method is not set up.');
    }
    const response = await devAccounts.auth.api.signInSocial({
      body: {
        provider,
        callbackURL: `${config.publicUrl}/dev/continue`,
        errorCallbackURL: `${config.publicUrl}/dev/login?error=social`,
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
    const session = await devAccounts.auth.api.getSession({ headers: c.req.raw.headers });
    if (session === null) return c.redirect('/dev/login?error=social', 302);
    if ((await devs.banOf(session.user.id)) !== undefined) {
      return c.html(
        devLoginPage('login', devAccounts.socialProviders, 'This account has been suspended.'),
        403,
      );
    }
    return begin(c, session.user.id);
  });

  // ---- signed in --------------------------------------------------------------------------

  /** The signed-in developer for a page of their own; anyone else is sent to log in or told no. */
  const mine = async (c: Context<Env>): Promise<Signed | Response> => {
    const here = await signedIn(c);
    if (here === undefined) return c.redirect('/dev/login', 302);
    if (here.viewer.username !== c.req.param('username')) {
      return c.html(notFoundBody(here.viewer), 404);
    }
    return here;
  };

  /** A form from one of these pages, from the right developer. */
  const sent = async (
    c: Context<Env>,
  ): Promise<{ here: Signed; form: Record<string, unknown> } | Response> => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const form = await c.req.parseBody();
    if (form.csrf !== here.viewer.csrf) {
      throw new ApiError(403, 'FORBIDDEN', 'Reload the page and try again.');
    }
    limit(`dev:${here.devId}`, 60, 60_000);
    return { here, form };
  };

  app.post('/logout', async (c) => {
    const here = await signedIn(c);
    const form = await c.req.parseBody();
    if (here !== undefined && form.csrf === here.viewer.csrf) await devs.endSession(here.token);
    deleteCookie(c, COOKIE, { path: '/dev' });
    return c.redirect('/dev', 303);
  });

  const rowsFor = async (devId: string) => rowsOf(await market.mine(devId));

  app.get('/:username', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    return c.html(
      dashboardBody(here.viewer, await market.publisherOf(here.devId), await rowsFor(here.devId)),
    );
  });

  const extensions = async (here: Signed, extra: { error?: string; done?: string } = {}) =>
    extensionsBody(here.viewer, {
      publisher: await market.publisherOf(here.devId),
      rows: await rowsFor(here.devId),
      ...extra,
    });

  app.get('/:username/extensions', async (c) => {
    const here = await mine(c);
    return here instanceof Response ? here : c.html(await extensions(here));
  });

  app.post('/:username/upload', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    try {
      const file = form.package;
      if (!(file instanceof File)) throw new ApiError(400, 'VALIDATION', 'Choose a .chx file.');
      limit(`publish:${here.devId}`, 20, 60 * 60_000);
      const v = await market.upload(person(here.devId), Buffer.from(await file.arrayBuffer()));
      return c.html(
        await extensions(here, { done: `${v.id} ${v.version} is waiting for approval.` }),
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return c.html(await extensions(here, { error: error.message }), 400);
    }
  });

  app.get('/:username/settings', async (c) => {
    const here = await mine(c);
    return here instanceof Response
      ? here
      : c.html(settingsBody(here.viewer, await market.publisherOf(here.devId)));
  });

  app.post('/:username/publisher', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    try {
      await market.claim(person(here.devId), field(form.name));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return c.html(
        settingsBody(here.viewer, await market.publisherOf(here.devId), error.message),
        400,
      );
    }
    return c.redirect(`/dev/${here.viewer.username}/settings`, 303);
  });

  app.post('/:username/delete', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here, form } = got;
    if (field(form.confirm).toLowerCase() !== 'delete') {
      return c.html(
        settingsBody(
          here.viewer,
          await market.publisherOf(here.devId),
          'Type "delete" to confirm.',
        ),
        400,
      );
    }
    await devs.endAll(here.devId);
    await market.forget(here.devId);
    await devAccounts.remove(here.devId);
    deleteCookie(c, COOKIE, { path: '/dev' });
    return c.redirect('/dev', 303);
  });

  app.get('/:username/access-tokens', async (c) => {
    const here = await mine(c);
    return here instanceof Response ? here : c.html(tokensBody(here.viewer, config.publicUrl));
  });

  app.post('/:username/access-tokens', async (c) => {
    const got = await sent(c);
    if (got instanceof Response) return got;
    const { here } = got;
    if ((await market.publisherOf(here.devId)) === undefined) {
      return c.html(
        tokensBody(here.viewer, config.publicUrl, undefined, 'Choose a publisher name first.'),
        400,
      );
    }
    return c.html(
      tokensBody(here.viewer, config.publicUrl, await market.newPublishToken(here.devId)),
    );
  });

  app.get('/:username/trusted-publishers', async (c) => {
    const here = await mine(c);
    return here instanceof Response ? here : c.html(trustedBody(here.viewer));
  });

  app.get('/:username/:id', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const id = c.req.param('id');
    const row = (await rowsFor(here.devId)).find((r) => r.id === id);
    if (row !== undefined) return c.html(ownExtensionBody(here.viewer, row));
    try {
      const detail = await market.detail(id, undefined);
      return await c.html(publicExtensionBody(here.viewer, detail));
    } catch {
      return c.html(notFoundBody(here.viewer), 404);
    }
  });

  app.get('/:username/:id/:version/package', async (c) => {
    const here = await mine(c);
    if (here instanceof Response) return here;
    const { id, version } = c.req.param();
    const data = await market.package(person(here.devId), id, version);
    return c.body(new Uint8Array(data), 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${id}-${version}.chx"`,
    });
  });

  return app;
}
