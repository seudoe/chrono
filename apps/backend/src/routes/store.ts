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
import { personOf } from './market.js';
import {
  adminPage,
  extensionPage,
  layout,
  listPage,
  notice,
  publishPage,
  type Viewer,
} from './storePages.js';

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
        styleSrc: ["'unsafe-inline'"],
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
    const { isAdmin } = await personOf(deps, userId);
    return {
      userId,
      email,
      isAdmin,
      needsProof: !isAdmin && config.adminEmails.includes(email),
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

  const admin = async (c: Context<Env>) => {
    const sent = await sender(c);
    if (!sent.viewer.isAdmin) throw new ApiError(403, 'FORBIDDEN', 'Only admins can do that.');
    return sent;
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
    return c.redirect('/store/publish', 303);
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

  app.get('/package/:id/:version', async (c) => {
    const viewer = await viewerOf(c);
    const { id, version } = c.req.param();
    const person = viewer === undefined ? undefined : await personOf(deps, viewer.userId);
    const data = market.package(person, id, version);
    return c.body(new Uint8Array(data), 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${id}-${version}.chx"`,
    });
  });

  // ---- publishing -------------------------------------------------------------------------------

  const publishing = (
    c: Context<Env>,
    viewer: Viewer,
    extra: { error?: string; done?: string; token?: string } = {},
    status: 200 | 400 = 200,
  ) =>
    c.html(
      publishPage(viewer, {
        publisher: market.publisherOf(viewer.userId),
        versions: market.mine(viewer.userId),
        ...extra,
      }),
      status,
    );

  app.get('/publish', async (c) => {
    const viewer = await viewerOf(c);
    if (viewer === undefined) return c.redirect('/store/signin', 302);
    const proof = viewer.needsProof
      ? {
          error:
            'To use your admin rights, sign out and sign in again with "Email me a code" or Google.',
        }
      : {};
    return publishing(c, viewer, proof);
  });

  /** Does one thing and shows the publishing page again, with the refusal if it was refused. */
  const attempt = async (
    c: Context<Env>,
    run: (
      viewer: Viewer,
      form: Record<string, unknown>,
    ) => Promise<{ done?: string; token?: string }>,
  ) => {
    const { viewer, form } = await sender(c);
    try {
      return await publishing(c, viewer, await run(viewer, form));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return publishing(c, viewer, { error: error.message }, 400);
    }
  };

  app.post('/publish/name', (c) =>
    attempt(c, async (viewer, form) => {
      market.claim(await personOf(deps, viewer.userId), field(form.name));
      return {};
    }),
  );

  app.post('/publish/upload', (c) =>
    attempt(c, async (viewer, form) => {
      const file = form.package;
      if (!(file instanceof File)) throw new ApiError(400, 'VALIDATION', 'Choose a .chx file.');
      deps.limit(`publish:${viewer.userId}`, 20, 60 * 60_000);
      const v = market.upload(
        await personOf(deps, viewer.userId),
        Buffer.from(await file.arrayBuffer()),
      );
      return { done: `${v.id} ${v.version} is waiting for approval.` };
    }),
  );

  app.post('/publish/token', (c) =>
    attempt(c, (viewer) => Promise.resolve({ token: market.newPublishToken(viewer.userId) })),
  );

  // ---- approvals --------------------------------------------------------------------------------

  const approvals = (c: Context<Env>, viewer: Viewer, error?: string) =>
    c.html(
      adminPage(
        viewer,
        market.waiting().map((v) => ({ version: v, current: market.current(v.id) })),
        market.search('', '', 'newest'),
        error,
      ),
      error === undefined ? 200 : 400,
    );

  app.get('/admin', async (c) => {
    const viewer = await viewerOf(c);
    if (viewer === undefined) return c.redirect('/store/signin', 302);
    if (!viewer.isAdmin) throw new ApiError(403, 'FORBIDDEN', 'Only admins can see this page.');
    return approvals(c, viewer);
  });

  const decide = async (c: Context<Env>, run: (form: Record<string, unknown>) => void) => {
    const { viewer, form } = await admin(c);
    try {
      run(form);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return approvals(c, viewer, error.message);
    }
    return c.redirect('/store/admin', 303);
  };

  app.post('/admin/approve', (c) =>
    decide(c, (form) => {
      market.approve(field(form.id), field(form.version));
    }),
  );
  app.post('/admin/reject', (c) =>
    decide(c, (form) => {
      market.reject(field(form.id), field(form.version), field(form.reason));
    }),
  );
  app.post('/admin/revoke', (c) =>
    decide(c, (form) => {
      market.revoke(field(form.id), null, field(form.reason));
    }),
  );
  app.post('/admin/review', async (c) => {
    const { form } = await admin(c);
    const id = field(form.id);
    market.removeReviewByKey(id, field(form.key));
    return c.redirect(`/store/x/${encodeURIComponent(id)}`, 303);
  });

  return app;
}
