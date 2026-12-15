/**
 * The marketplace website (prompt 12 §7): browsing for everyone, reviews for people signed in on
 * /user. Every form carries a value only this site's pages know.
 */
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { hashToken } from '../auth.js';
import type { Deps } from '../deps.js';
import { ApiError, maxBody, type Env } from '../http.js';
import { MAX_PACKAGE_BYTES, type Sort } from '../market/market.js';
import { PERSON_COOKIE } from '../people.js';
import { extensionPage, layout, listPage, notice, type Viewer } from './storePages.js';

const SORTS: readonly string[] = ['relevance', 'installs', 'rating', 'newest'];

const field = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function storeRoutes(deps: Deps): Hono<Env> {
  const { market, accounts, people } = deps;
  const app = new Hono<Env>();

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
    const token = getCookie(c, PERSON_COOKIE);
    if (token === undefined) return undefined;
    const userId = people.session(token);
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
  // The store has no accounts of its own: it reads the website login of /user.

  app.get('/signin', (c) => c.redirect('/user/login?next=/store', 302));

  app.post('/signout', async (c) => {
    await sender(c);
    people.endSession(getCookie(c, PERSON_COOKIE) ?? '');
    deleteCookie(c, PERSON_COOKIE, { path: '/' });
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
