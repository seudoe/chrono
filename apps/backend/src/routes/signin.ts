/**
 * Sign-in from a device (decision K10): the system browser shows these pages, the device gets a
 * one-time code on its own redirect address and swaps it, with the PKCE verifier, for tokens.
 */
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  ACCESS_TTL_MS,
  REFRESH_TTL_MS,
  accessToken,
  challengeOf,
  hashToken,
  secretToken,
} from '../auth.js';
import type { Deps } from '../deps.js';
import { PERSON_COOKIE } from '../people.js';
import type { Flow, Session } from '../data/devices.js';
import { ApiError, jsonBody, maxBody, type Env } from '../http.js';
import {
  MAX_PASSWORD,
  MIN_PASSWORD,
  codePage,
  emailPage,
  forgotPage,
  passwordPage,
  registerPage,
  resetPage,
  type Visit,
} from './signinPages.js';

const FLOW_TTL_MS = 15 * 60_000;
const CODE_TTL_MS = 2 * 60_000;

/** The person's own machine, or this server's own web app. */
const redirectUri = (publicUrl: string) =>
  z
    .string()
    .max(200)
    .refine(
      (v) =>
        v === 'kalends://auth/callback' ||
        /^http:\/\/127\.0\.0\.1:\d{1,5}\/callback$/.test(v) ||
        v === `${publicUrl}/callback`,
      'Unknown redirect address.',
    );

const authorizeQuery = (publicUrl: string) =>
  z.object({
    code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    state: z.string().min(8).max(200),
    redirect_uri: redirectUri(publicUrl),
    device_name: z.string().trim().min(1).max(60),
    platform: z.string().max(20),
  });

const Email = z.email().max(200);
const NewPassword = z.string().min(MIN_PASSWORD).max(MAX_PASSWORD);
const field = (v: unknown): string => (typeof v === 'string' ? v : '');
const address = (v: unknown): string => field(v).trim().toLowerCase();

export function signInRoutes(deps: Deps): Hono<Env> {
  const { devices, accounts, config, now, limit, people } = deps;
  const app = new Hono<Env>();
  // Only these paths: this router shares /v1 with sync and files, which take far more.
  app.use('/desktop/*', maxBody(64 * 1024));
  app.use('/auth/*', maxBody(64 * 1024));
  app.use(
    '/desktop/*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        // Only this site's own files.
        styleSrc: ["'self'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'"],
        fontSrc: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    }),
  );

  const flowOf = async (id: string): Promise<Flow & { state: string }> => {
    const flow = await devices.flow(id, now());
    if (flow === undefined) {
      throw new ApiError(400, 'FLOW_EXPIRED', 'This sign-in expired. Start again from the app.');
    }
    return flow;
  };

  const visit = async (id: string, known?: Flow): Promise<Visit> => ({
    flowId: id,
    device: (known ?? (await flowOf(id))).deviceName,
    social: accounts.socialProviders,
  });

  /** Hands the one-time code back to the device that started the flow. */
  const finish = async (flowId: string, userId: string): Promise<string> => {
    const flow = await flowOf(flowId);
    await devices.dropFlow(flowId);
    const code = secretToken();
    await devices.saveCode(hashToken(code), userId, flow, now() + CODE_TTL_MS);
    const url = new URL(flow.redirectUri);
    url.searchParams.set('code', code);
    url.searchParams.set('state', flow.state);
    return url.toString();
  };

  app.get('/desktop/authorize', async (c) => {
    const q = authorizeQuery(config.publicUrl).safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'VALIDATION', 'This sign-in link is not valid.');
    const flow: Flow = {
      challenge: q.data.code_challenge,
      redirectUri: q.data.redirect_uri,
      deviceName: q.data.device_name,
      platform: q.data.platform,
    };
    const id = secretToken();
    await devices.saveFlow(id, q.data.state, flow, now() + FLOW_TTL_MS);
    // The web app's own calendar page, opened by someone already signed in on this website: no
    // second sign-in. The apps on a person's machine always show the page.
    const token = getCookie(c, PERSON_COOKIE);
    const known = token === undefined ? undefined : await people.session(token);
    if (known !== undefined && q.data.redirect_uri === `${config.publicUrl}/callback`) {
      return c.redirect(await finish(id, known), 302);
    }
    return c.html(passwordPage(await visit(id, flow)));
  });

  app.get('/desktop/signin', async (c) => {
    const id = c.req.query('flow') ?? '';
    // Where a provider that could not sign the person in sends them back to.
    const refused =
      c.req.query('error') === undefined
        ? undefined
        : 'That did not work. If this email already has a password here, sign in with it.';
    return c.html(passwordPage(await visit(id), refused));
  });
  app.get('/desktop/register', async (c) =>
    c.html(registerPage(await visit(c.req.query('flow') ?? ''))),
  );
  app.get('/desktop/code', async (c) => c.html(emailPage(await visit(c.req.query('flow') ?? ''))));
  app.get('/desktop/forgot', async (c) =>
    c.html(forgotPage(await visit(c.req.query('flow') ?? ''))),
  );

  app.post('/desktop/register', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const here = await visit(flowId);
    const name = field(form.name).trim();
    const email = address(form.email);
    const again = (error: string) => c.html(registerPage(here, error, name, email), 400);
    if (name === '' || name.length > 80) return again('Enter your name.');
    if (!Email.safeParse(email).success) return again('Enter a valid email address.');
    const password = NewPassword.safeParse(field(form.password));
    if (!password.success) {
      return again(`Use a password of ${String(MIN_PASSWORD)} characters or more.`);
    }
    limit('register', 30, 10 * 60_000);
    const userId = await accounts.register(name, email, password.data);
    if (userId === undefined) {
      return again('That email already has an account. Sign in, or reset the password.');
    }
    return c.redirect(await finish(flowId, userId), 303);
  });

  app.post('/desktop/password', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const here = await visit(flowId);
    const email = address(form.email);
    limit(`password:${email}`, 10, 10 * 60_000);
    limit('password', 200, 10 * 60_000);
    const userId = await accounts.checkPassword(email, field(form.password));
    if (userId === undefined) {
      return c.html(passwordPage(here, 'Wrong email or password.', email), 401);
    }
    return c.redirect(await finish(flowId, userId), 303);
  });

  app.post('/desktop/forgot', async (c) => {
    const form = await c.req.parseBody();
    const here = await visit(field(form.flow));
    const email = address(form.email);
    if (!Email.safeParse(email).success) {
      return c.html(forgotPage(here, 'Enter a valid email address.'), 400);
    }
    limit(`otp:${email}`, 5, 10 * 60_000);
    limit('otp', 100, 10 * 60_000);
    await accounts.sendResetCode(email);
    return c.html(resetPage(here, email));
  });

  app.post('/desktop/reset', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const here = await visit(flowId);
    const email = address(form.email);
    limit(`verify:${flowId}`, 10, 10 * 60_000);
    const password = NewPassword.safeParse(field(form.password));
    if (!password.success) {
      const hint = `Use a password of ${String(MIN_PASSWORD)} characters or more.`;
      return c.html(resetPage(here, email, hint), 400);
    }
    const changed = await accounts.resetPassword(email, field(form.otp), password.data);
    const userId = changed ? await accounts.checkPassword(email, password.data) : undefined;
    if (userId === undefined) {
      return c.html(resetPage(here, email, 'That code is wrong or expired.'), 400);
    }
    return c.redirect(await finish(flowId, userId), 303);
  });

  app.post('/desktop/email', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const here = await visit(flowId);
    const email = Email.safeParse(address(form.email));
    if (!email.success) return c.html(emailPage(here, 'Enter a valid email address.'), 400);
    limit(`otp:${email.data}`, 5, 10 * 60_000);
    limit('otp', 100, 10 * 60_000);
    await accounts.sendCode(email.data);
    return c.html(codePage(here, email.data));
  });

  app.post('/desktop/verify', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const email = field(form.email);
    const here = await visit(flowId);
    limit(`verify:${flowId}`, 10, 10 * 60_000);
    const userId = await accounts.verifyCode(email, field(form.otp));
    if (userId === undefined) {
      return c.html(
        codePage(here, email, 'That code is wrong or expired. Start again for a new one.'),
        400,
      );
    }
    return c.redirect(await finish(flowId, userId), 303);
  });

  app.get('/desktop/social/:provider', async (c) => {
    const provider = c.req.param('provider');
    const flowId = c.req.query('flow') ?? '';
    await flowOf(flowId);
    if (!accounts.socialProviders.includes(provider)) {
      throw new ApiError(404, 'NOT_FOUND', 'That sign-in method is not set up.');
    }
    const response = await accounts.auth.api.signInSocial({
      body: {
        provider,
        callbackURL: `${config.publicUrl}/v1/desktop/continue?flow=${flowId}`,
        errorCallbackURL: `${config.publicUrl}/v1/desktop/signin?flow=${flowId}`,
        disableRedirect: false,
      },
      asResponse: true,
    });
    const target = ((await response.clone().json()) as { url?: string }).url;
    if (target === undefined) throw new ApiError(503, 'UNAVAILABLE', 'Sign-in is not available.');
    for (const cookie of response.headers.getSetCookie()) {
      c.header('set-cookie', cookie, { append: true });
    }
    return c.redirect(target, 302);
  });

  app.get('/desktop/continue', async (c) => {
    const session = await accounts.auth.api.getSession({ headers: c.req.raw.headers });
    if (session === null) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign-in did not finish.');
    return c.redirect(await finish(c.req.query('flow') ?? '', session.user.id), 303);
  });

  const tokens = (session: Session, refreshToken: string) => ({
    accessToken: accessToken(config.secret, session, now()),
    expiresIn: ACCESS_TTL_MS / 1000,
    refreshToken,
    userId: session.userId,
    deviceId: session.deviceId,
  });

  app.post('/desktop/token', async (c) => {
    const b = await jsonBody(
      c,
      z.object({
        code: z.string().max(200),
        codeVerifier: z.string().min(43).max(128),
        redirectUri: redirectUri(config.publicUrl),
      }),
    );
    const grant = await devices.takeCode(hashToken(b.code), now());
    if (grant?.challenge !== challengeOf(b.codeVerifier) || grant.redirectUri !== b.redirectUri) {
      throw new ApiError(401, 'INVALID_GRANT', 'Sign-in could not be completed. Try again.');
    }
    const session = { userId: grant.userId, deviceId: randomUUID() };
    const refresh = secretToken();
    await devices.create(session, grant, hashToken(refresh), now(), now() + REFRESH_TTL_MS);
    return c.json({ ...tokens(session, refresh), email: await accounts.email(grant.userId) });
  });

  app.post('/auth/refresh', async (c) => {
    const b = await jsonBody(c, z.object({ refreshToken: z.string().max(200) }));
    const old = hashToken(b.refreshToken);
    if ((await devices.statusByRefresh(old)) === 'wipe') {
      throw new ApiError(401, 'DEVICE_WIPE', 'This device was removed and asked to erase.');
    }
    const next = secretToken();
    const session = await devices.rotate(old, hashToken(next), now(), now() + REFRESH_TTL_MS);
    if (typeof session === 'string') {
      throw new ApiError(401, 'SESSION_ENDED', 'Sign in again.');
    }
    return c.json(tokens(session, next));
  });

  return app;
}
