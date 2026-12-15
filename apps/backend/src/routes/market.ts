/** The marketplace as the apps and the command line use it (prompt 12). */
import { Hono } from 'hono';
import { z } from 'zod';
import { ADMIN } from '../auth.js';
import type { Deps } from '../deps.js';
import { ApiError, jsonBody, maxBody, type Env } from '../http.js';
import { MAX_PACKAGE_BYTES, MAX_REVIEW, type Person, type Sort } from '../market/market.js';

const Sorting = z.enum(['relevance', 'installs', 'rating', 'newest']).catch('relevance');
const Installed = z.object({
  installed: z.array(z.object({ id: z.string().max(100), sha256: z.string().max(100) })).max(200),
});
const NewReview = z.object({
  stars: z.number().int().min(1).max(5),
  text: z.string().max(MAX_REVIEW),
});
const Shared = z.object({ extensionId: z.string().max(100), url: z.string().max(500) });

/**
 * An admin is a listed address that has been proved to belong to the person: the one in
 * CHRONO_ADMIN_EMAIL, or, on a server that stays on this computer, the test admin.
 */
export async function personOf(deps: Deps, userId: string): Promise<Person> {
  const { email, verified } = await deps.accounts.profile(userId);
  const listed =
    email === deps.config.CHRONO_ADMIN_EMAIL || (deps.config.localOnly && email === ADMIN.email);
  const isAdmin = verified && email !== '' && listed;
  return { userId, isAdmin };
}

export function marketRoutes(deps: Deps): Hono<Env> {
  const { market } = deps;
  const app = new Hono<Env>();

  app.get('/key', (c) => c.json({ publicKey: market.publicKey }));
  app.get('/extensions', (c) =>
    c.json({
      extensions: market.search(
        c.req.query('q') ?? '',
        c.req.query('category') ?? '',
        Sorting.parse(c.req.query('sort') ?? 'relevance') satisfies Sort,
      ),
      categories: market.categories(),
    }),
  );
  app.get('/extensions/:id', (c) => c.json(market.detail(c.req.param('id'), c.var.session.userId)));
  app.get('/extensions/:id/:version/package', async (c) => {
    const person = await personOf(deps, c.var.session.userId);
    const data = market.package(person, c.req.param('id'), c.req.param('version'));
    return c.body(new Uint8Array(data), 200, { 'content-type': 'application/zip' });
  });
  app.post('/extensions/:id/installed', (c) => {
    market.installed(c.req.param('id'), c.var.session.userId);
    return c.json({ ok: true });
  });
  app.put('/extensions/:id/review', maxBody(8 * 1024), async (c) => {
    const { userId } = c.var.session;
    deps.limit(`review:${userId}`, 20, 60 * 60_000);
    const b = await jsonBody(c, NewReview);
    const { name } = await deps.accounts.profile(userId);
    market.review(c.req.param('id'), userId, name, b.stars, b.text);
    return c.json({ ok: true });
  });
  app.delete('/extensions/:id/review', (c) => {
    market.removeReview(c.req.param('id'), c.var.session.userId);
    return c.json({ ok: true });
  });
  app.post('/updates', maxBody(64 * 1024), async (c) => {
    const b = await jsonBody(c, Installed);
    return c.json({ updates: market.updates(b.installed) });
  });
  app.post('/shared', maxBody(8 * 1024), async (c) => {
    deps.limit(`shared:${c.var.session.userId}`, 120, 60_000);
    const b = await jsonBody(c, Shared);
    const maxAge = market.sharedMaxAge(b.extensionId, b.url);
    if (maxAge === undefined) {
      throw new ApiError(404, 'NOT_FOUND', 'That address is not shared.');
    }
    const answer = await deps.shared(b.url, maxAge);
    if (answer === undefined) throw new ApiError(502, 'UPSTREAM_FAILED', 'The request failed.');
    return c.json(answer);
  });
  return app;
}

/** `chrono publish`: the token is the sign-in, and it can do nothing but upload. */
export function publishRoutes(deps: Deps): Hono<Env> {
  const app = new Hono<Env>();
  app.post('/publish', maxBody(MAX_PACKAGE_BYTES + 1024), async (c) => {
    const header = c.req.header('authorization') ?? '';
    const userId = header.startsWith('Bearer ')
      ? deps.market.tokenOwner(header.slice(7))
      : undefined;
    if (userId === undefined) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'That publishing token is not valid.');
    }
    deps.limit(`publish:${userId}`, 20, 60 * 60_000);
    const data = Buffer.from(await c.req.arrayBuffer());
    const v = deps.market.upload(await personOf(deps, userId), data);
    return c.json({ id: v.id, version: v.version, status: v.status });
  });
  return app;
}
