/**
 * The marketplace website (prompt 12 §7). Signing in reuses the device sign-in pages and ends in a
 * cookie; every form carries a value only this site's pages know.
 */
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { hashToken, secretToken } from '../auth.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { MAX_PACKAGE_BYTES, type Sort } from '../market/market.js';
import { extensionPage, layout, listPage, notice, type Viewer } from './storePages.js';

const SESSION = 'chrono_store';
const STATE = 'chrono_store_state';
const SORTS: readonly string[] = ['relevance', 'installs', 'rating', 'newest'];

const field = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function storeRoutes(deps: Deps): Hono<Env> {
  const { market, accounts, devices, config, now } = deps;
  const app = new Hono<Env>();
  const callback = `${config.publicUrl}/store/signed-in`;
  const cookie = {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/store',
    secure: config.publicUrl.startsWith('https:'),
  } as const;

  app.use('*', maxBody(MAX_PACKAGE_BYTES + 64 * 1024));
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        // Only this site's own files.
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
  // People read these answers, so a refusal is a page too.
  app.onError((error, c) => {
    if (!(error instanceof ApiError)) throw error;
    return c.html(layout(undefined, 'Not possible', notice(error.message)), error.status);
  });

  const viewerOf = async (c: Context<Env>): Promise<Viewer | undefined> => {
    const token = getCookie(c, SESSION);
    if (token === undefined) return undefined;
    const userId = market.webSession(token);
    if (userId === undefined) return undefined;
    const { email } = await accounts.profile(userId);
    return {
      userId,
      email,
      csrf: hashToken(`csrf:${token}`),
    };
  };

  /** The signed-in person sending a form from one of these pages. */
  const sender = async (
    c: Context<Env>,
  ): Promise<{ viewer: Viewer; form: Record<string, unknown> }> => {
    const viewer = await viewerOf(c);
    if (viewer === undefined) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.');
    const form = await c.req.parseBody();
    if (form.csrf !== viewer.csrf) {
      throw new ApiError(403, 'FORBIDDEN', 'Reload the page and try again.');
    }
    deps.limit(`store:${viewer.userId}`, 60, 60_000);
    return { viewer, form };
  };

  // ---- signing in -------------------------------------------------------------------------------

  app.get('/signin', (c) => {
    const flow = secretToken();
    const state = secretToken();
    devices.saveFlow(
      flow,
      state,
      // No verifier hashes to this, so the code of this flow is of no use to a device.
      { challenge: 'website', redirectUri: callback, deviceName: 'this website', platform: 'web' },
      now() + 15 * 60_000,
    );
    setCookie(c, STATE, state, { ...cookie, maxAge: 15 * 60 });
    return c.redirect(`${config.publicUrl}/v1/desktop/signin?flow=${flow}`, 302);
  });

  app.get('/signed-in', (c) => {
    const state = getCookie(c, STATE);
    const grant = devices.takeCode(hashToken(c.req.query('code') ?? ''), now());
    if (state === undefined || state !== c.req.query('state') || grant?.redirectUri !== callback) {
      throw new ApiError(401, 'INVALID_GRANT', 'Sign-in could not be completed. Try again.');
    }
    deleteCookie(c, STATE, cookie);
    setCookie(c, SESSION, market.startWebSession(grant.userId), {
      ...cookie,
      maxAge: 7 * 24 * 60 * 60,
    });
    return c.redirect('/store', 303);
  });

  app.post('/signout', async (c) => {
    await sender(c);
    market.endWebSession(getCookie(c, SESSION) ?? '');
    deleteCookie(c, SESSION, cookie);
    return c.redirect('/store', 303);
  });

  // ---- browsing ---------------------------------------------------------------------------------

  app.get('/', async (c) => {
    const sort = c.req.query('sort') ?? '';
    const query = {
      q: c.req.query('q') ?? '',
      category: c.req.query('category') ?? '',
      sort: (SORTS.includes(sort) ? sort : 'relevance') as Sort,
    };
    const found = market.search(query.q, query.category, query.sort);
    return c.html(listPage(await viewerOf(c), found, market.categories(), query));
  });

  app.get('/x/:id', async (c) => {
    const viewer = await viewerOf(c);
    return c.html(extensionPage(viewer, market.detail(c.req.param('id'), viewer?.userId)));
  });

  app.post('/x/:id/review', async (c) => {
    const { viewer, form } = await sender(c);
    const id = c.req.param('id');
    const stars = Number(field(form.stars));
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      throw new ApiError(400, 'VALIDATION', 'Choose 1 to 5 stars.');
    }
    const { name } = await accounts.profile(viewer.userId);
    market.review(id, viewer.userId, name, stars, field(form.text));
    return c.redirect(`/store/x/${encodeURIComponent(id)}`, 303);
  });

  app.post('/x/:id/review/delete', async (c) => {
    const { viewer } = await sender(c);
    const id = c.req.param('id');
    market.removeReview(id, viewer.userId);
    return c.redirect(`/store/x/${encodeURIComponent(id)}`, 303);
  });

  app.get('/package/:id/:version', (c) => {
    const { id, version } = c.req.param();
    const data = market.package(undefined, id, version);
    return c.body(new Uint8Array(data), 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${id}-${version}.chx"`,
    });
  });

  // Publishing and approving moved to /dev and /admin.
  app.get('/publish', (c) => c.redirect('/dev', 301));

  return app;
}
