/**
 * Sign-in from a device (decision K10): the system browser shows these pages, the device gets a
 * one-time code on its own redirect address and swaps it, with the PKCE verifier, for tokens.
 */
import { Hono } from 'hono';
import { html } from 'hono/html';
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
import type { Flow, Session } from '../data/devices.js';
import { ApiError, jsonBody, maxBody, type Env } from '../http.js';

const FLOW_TTL_MS = 15 * 60_000;
const CODE_TTL_MS = 2 * 60_000;

/** Only addresses that stay on the person's own machine. */
const redirectUri = z
  .string()
  .max(200)
  .refine(
    (v) => v === 'chrono://auth/callback' || /^http:\/\/127\.0\.0\.1:\d{1,5}\/callback$/.test(v),
    'Unknown redirect address.',
  );

const AuthorizeQuery = z.object({
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  state: z.string().min(8).max(200),
  redirect_uri: redirectUri,
  device_name: z.string().trim().min(1).max(60),
  platform: z.string().max(20),
});

const page = (title: string, content: unknown) =>
  html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Chrono</title>
        <style>
          body {
            font:
              16px/1.5 system-ui,
              sans-serif;
            max-width: 22rem;
            margin: 12vh auto;
            padding: 0 1rem;
          }
          input,
          button {
            font: inherit;
            width: 100%;
            box-sizing: border-box;
            padding: 0.6rem;
            margin-top: 0.5rem;
          }
          .provider {
            display: block;
            text-align: center;
            padding: 0.6rem;
            border: 1px solid #888;
            border-radius: 4px;
            color: inherit;
            text-decoration: none;
            font-weight: 600;
          }
          .or {
            text-align: center;
            opacity: 0.7;
          }
          .error {
            color: #b00020;
          }
          @media (prefers-color-scheme: dark) {
            body {
              background: #141414;
              color: #eee;
            }
            .error {
              color: #ff8a8a;
            }
          }
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        ${content}
      </body>
    </html>`;

const NAMES: Record<string, string> = { google: 'Google', github: 'GitHub' };

const emailForm = (flowId: string, flow: Flow, social: readonly string[], error?: string) =>
  page(
    'Sign in',
    html`<p>This signs in <strong>${flow.deviceName}</strong>.</p>
      ${error === undefined ? '' : html`<p class="error" role="alert">${error}</p>`}
      ${social.map(
        (p) =>
          html`<a class="provider" href="/v1/desktop/social/${p}?flow=${flowId}"
            >Continue with ${NAMES[p] ?? p}</a
          >`,
      )}
      ${social.length > 0 ? html`<p class="or">or use an email code</p>` : ''}
      <form method="post" action="/v1/desktop/email">
        <input type="hidden" name="flow" value="${flowId}" />
        <label>Email <input type="email" name="email" required autofocus /></label>
        <button type="submit">Send me a code</button>
      </form>`,
  );

const codeForm = (flowId: string, email: string, error?: string) =>
  page(
    'Enter the code',
    html`<p>A 6-digit code was sent to <strong>${email}</strong>.</p>
      <p>This is a local server, so the code is printed in the window that runs it.</p>
      ${error === undefined ? '' : html`<p class="error" role="alert">${error}</p>`}
      <form method="post" action="/v1/desktop/verify">
        <input type="hidden" name="flow" value="${flowId}" />
        <input type="hidden" name="email" value="${email}" />
        <label
          >Code
          <input
            name="otp"
            inputmode="numeric"
            pattern="[0-9]{6}"
            maxlength="6"
            required
            autofocus
          />
        </label>
        <button type="submit">Sign in</button>
      </form>`,
  );

const field = (v: unknown): string => (typeof v === 'string' ? v : '');

export function signInRoutes(deps: Deps): Hono<Env> {
  const { devices, accounts, config, now, limit } = deps;
  const app = new Hono<Env>();
  // Only these paths: this router shares /v1 with sync and files, which take far more.
  app.use('/desktop/*', maxBody(64 * 1024));
  app.use('/auth/*', maxBody(64 * 1024));
  app.use(
    '/desktop/*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        styleSrc: ["'unsafe-inline'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    }),
  );

  const flowOf = (id: string) => {
    const flow = devices.flow(id, now());
    if (flow === undefined) {
      throw new ApiError(400, 'FLOW_EXPIRED', 'This sign-in expired. Start again from the app.');
    }
    return flow;
  };

  /** Hands the one-time code back to the device that started the flow. */
  const finish = (flowId: string, userId: string): string => {
    const flow = flowOf(flowId);
    devices.dropFlow(flowId);
    const code = secretToken();
    devices.saveCode(hashToken(code), userId, flow, now() + CODE_TTL_MS);
    const url = new URL(flow.redirectUri);
    url.searchParams.set('code', code);
    url.searchParams.set('state', flow.state);
    return url.toString();
  };

  app.get('/desktop/authorize', (c) => {
    const q = AuthorizeQuery.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'VALIDATION', 'This sign-in link is not valid.');
    const flow: Flow = {
      challenge: q.data.code_challenge,
      redirectUri: q.data.redirect_uri,
      deviceName: q.data.device_name,
      platform: q.data.platform,
    };
    const id = secretToken();
    devices.saveFlow(id, q.data.state, flow, now() + FLOW_TTL_MS);
    return c.html(emailForm(id, flow, accounts.socialProviders));
  });

  app.post('/desktop/email', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const flow = flowOf(flowId);
    const email = z.email().max(200).safeParse(field(form.email).trim().toLowerCase());
    if (!email.success) {
      return c.html(
        emailForm(flowId, flow, accounts.socialProviders, 'Enter a valid email address.'),
        400,
      );
    }
    limit(`otp:${email.data}`, 5, 10 * 60_000);
    limit('otp', 100, 10 * 60_000);
    await accounts.sendCode(email.data);
    return c.html(codeForm(flowId, email.data));
  });

  app.post('/desktop/verify', async (c) => {
    const form = await c.req.parseBody();
    const flowId = field(form.flow);
    const email = field(form.email);
    flowOf(flowId);
    limit(`verify:${flowId}`, 10, 10 * 60_000);
    const userId = await accounts.verifyCode(email, field(form.otp));
    if (userId === undefined) {
      return c.html(
        codeForm(flowId, email, 'That code is wrong or expired. Start again for a new one.'),
        400,
      );
    }
    return c.redirect(finish(flowId, userId), 303);
  });

  app.get('/desktop/social/:provider', async (c) => {
    const provider = c.req.param('provider');
    const flowId = c.req.query('flow') ?? '';
    flowOf(flowId);
    if (!accounts.socialProviders.includes(provider)) {
      throw new ApiError(404, 'NOT_FOUND', 'That sign-in method is not set up.');
    }
    const response = await accounts.auth.api.signInSocial({
      body: {
        provider,
        callbackURL: `${config.publicUrl}/v1/desktop/continue?flow=${flowId}`,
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
    return c.redirect(finish(c.req.query('flow') ?? '', session.user.id), 303);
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
        redirectUri,
      }),
    );
    const grant = devices.takeCode(hashToken(b.code), now());
    if (grant?.challenge !== challengeOf(b.codeVerifier) || grant.redirectUri !== b.redirectUri) {
      throw new ApiError(401, 'INVALID_GRANT', 'Sign-in could not be completed. Try again.');
    }
    const session = { userId: grant.userId, deviceId: randomUUID() };
    const refresh = secretToken();
    devices.create(session, grant, hashToken(refresh), now(), now() + REFRESH_TTL_MS);
    return c.json({ ...tokens(session, refresh), email: await accounts.email(grant.userId) });
  });

  app.post('/auth/refresh', async (c) => {
    const b = await jsonBody(c, z.object({ refreshToken: z.string().max(200) }));
    const old = hashToken(b.refreshToken);
    if (devices.statusByRefresh(old) === 'wipe') {
      throw new ApiError(401, 'DEVICE_WIPE', 'This device was removed and asked to erase.');
    }
    const next = secretToken();
    const session = devices.rotate(old, hashToken(next), now(), now() + REFRESH_TTL_MS);
    if (typeof session === 'string') {
      throw new ApiError(401, 'SESSION_ENDED', 'Sign in again.');
    }
    return c.json(tokens(session, next));
  });

  return app;
}
