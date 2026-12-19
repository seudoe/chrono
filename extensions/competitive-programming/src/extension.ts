/**
 * Programming contests as provided events: only this extension can change them. Each site is its
 * own collection, so one site being down leaves the others, and its own events, as they were.
 */
import { isKalendsError, time, type ExtensionContext, type ProvidedEvent } from 'kalends/sdk';
import { NAMES, SITES, upcoming, type Contest, type Site } from './sites.js';

/** A contest that has started leaves the site's list; it stays on the calendar this long. */
const KEEP_SECONDS = 30 * 86_400;

function eventFor(site: Site, c: Contest): ProvidedEvent {
  return {
    id: c.id,
    title: c.title,
    semanticType: 'event',
    url: c.url,
    tags: [site],
    temporal: time.interval(
      time.fromEpochSeconds(c.start),
      time.fromEpochSeconds(c.end),
      time.zone(),
    ),
  };
}

async function syncSite(
  ctx: ExtensionContext,
  site: Site,
  settings: Record<string, unknown>,
): Promise<number> {
  // Each site's contests have their own folder; an empty answer is only ever sent on purpose.
  const options = { allowEmpty: true, folder: NAMES[site] };
  if (settings[site] === false) {
    await ctx.api.provided.set(site, [], options);
    return 0;
  }
  const fresh = await upcoming(ctx, site);
  const key = `seen:${site}`;
  const before = (await ctx.api.storage.local.get<Contest[]>(key)) ?? [];
  const now = Date.now() / 1000;
  const listed = new Set(fresh.map((c) => c.id));
  // Gone before it started means cancelled; gone afterwards means it has simply happened.
  const held = before.filter(
    (c) => !listed.has(c.id) && c.start <= now && c.end > now - KEEP_SECONDS,
  );
  const all = [...fresh, ...held];
  await ctx.api.storage.local.set(key, all);
  const wanted = all.filter(
    (c) => c.kinds.length === 0 || c.kinds.some((k) => (settings[k] ?? on(k)) === true),
  );
  // Everything switched off is a real answer; `upcoming` has already refused an empty list.
  const result = await ctx.api.provided.set(
    site,
    wanted.map((c) => eventFor(site, c)),
    options,
  );
  return result.added;
}

/** What a kind is before anyone touches its setting: AtCoder's weekday contests start off. */
const on = (kind: string): boolean => kind !== 'atcoderWeekday';

interface Outcome {
  readonly added: number;
  readonly failed: readonly string[];
}

async function sync(ctx: ExtensionContext): Promise<Outcome> {
  const settings = await ctx.api.settings.getAll();
  let added = 0;
  const failed: string[] = [];
  for (const site of SITES) {
    try {
      added += await syncSite(ctx, site, settings);
    } catch (error) {
      failed.push(NAMES[site]);
      ctx.api.log.warn(`${NAMES[site]}: ${String(error)}`);
    }
  }
  return { added, failed };
}

/** A popup is a courtesy: the app limits how often they appear. */
async function say(ctx: ExtensionContext, text: string): Promise<void> {
  try {
    await ctx.api.window.showMessage(text);
  } catch (error) {
    if (!isKalendsError(error) || error.code !== 'RATE_LIMITED') throw error;
  }
}

export function activate(ctx: ExtensionContext): void {
  let running: Promise<unknown> = Promise.resolve();
  let waiting: Promise<Outcome> | undefined;
  // One at a time, and whatever arrives before the next one starts shares it: switching several
  // settings in a row must not fetch every site once per switch.
  const run = (): Promise<Outcome> => {
    if (waiting !== undefined) return waiting;
    const next = running.then(() => {
      waiting = undefined;
      return sync(ctx);
    });
    waiting = next;
    running = next.catch(() => undefined);
    return next;
  };
  const quietly = (): void => {
    run().catch((error: unknown) => {
      ctx.api.log.warn(String(error));
    });
  };

  ctx.subscriptions.push(
    ctx.api.commands.register('usen.competitive-programming.sync', async () => {
      const { added, failed } = await run();
      const missed = failed.length > 0 ? ` Could not update: ${failed.join(', ')}.` : '';
      await say(ctx, `Contests updated. New: ${String(added)}.${missed}`);
    }),
    ctx.api.scheduler.onJob('refresh', run),
    ctx.api.settings.onDidChange(quietly),
  );
  if (ctx.activationReason === 'onInstall') quietly();
}
