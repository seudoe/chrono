/**
 * Programming contests as provided events: only this extension can change them. Each site is its
 * own collection, so one site being down leaves the others, and its own events, as they were.
 */
import { isKalendsError, time, type ExtensionContext, type ProvidedEvent } from 'kalends/sdk';
import { NAMES, SITES, upcoming, type Contest, type Site } from './sites.js';

const VIEW = 'usen.competitive-programming.main';

/** A contest you said you took part in. It is kept for good. */
type Participated = Contest & { readonly site: Site };

/** A contest that has started leaves the site's list; it stays on the calendar this long. */
const KEEP_SECONDS = 30 * 86_400;

function eventFor(site: Site, c: Contest, took: boolean): ProvidedEvent {
  return {
    id: c.id,
    title: took ? `✓ ${c.title}` : c.title,
    semanticType: 'event',
    url: c.url,
    tags: took ? [site, 'participated'] : [site],
    temporal: time.interval(
      time.fromEpochSeconds(c.start),
      time.fromEpochSeconds(c.end),
      time.zone(),
    ),
  };
}

const seen = async (ctx: ExtensionContext, site: Site): Promise<Contest[] | undefined> =>
  (await ctx.api.storage.local.get<Contest[]>(`seen:${site}`)) ?? undefined;

/** Everything a redraw needs, read once: the app limits how often an extension may ask. */
async function read(ctx: ExtensionContext) {
  const settings = await ctx.api.settings.getAll();
  const mine = (await ctx.api.storage.local.get<Participated[]>('participated')) ?? [];
  const listed: Partial<Record<Site, Contest[]>> = {};
  for (const site of SITES) {
    const found = await seen(ctx, site);
    if (found !== undefined) listed[site] = found;
  }
  return { settings, mine, listed };
}

type State = Awaited<ReturnType<typeof read>>;

/** What each site was last given, so that a redraw which changes nothing asks the app nothing. */
const given = new WeakMap<ExtensionContext, Map<Site, string>>();

/** Each site's contests have their own folder. An app too old to know folders gets none. */
async function provide(ctx: ExtensionContext, site: Site, events: ProvidedEvent[]) {
  const last = given.get(ctx) ?? new Map<Site, string>();
  given.set(ctx, last);
  const next = JSON.stringify(events);
  if (last.get(site) === next) return { added: 0 };
  // An empty answer is only ever sent on purpose.
  const options = { allowEmpty: true };
  let result;
  try {
    result = await ctx.api.provided.set(site, events, { ...options, folder: NAMES[site] });
  } catch (error) {
    if (!String(error).includes('"folder"')) throw error;
    result = await ctx.api.provided.set(site, events, options);
  }
  last.set(site, next);
  return result;
}

/** Puts on the calendar what the last download and your choices add up to. No network. */
async function publish(ctx: ExtensionContext, site: Site, state: State): Promise<number> {
  const { settings } = state;
  if (settings[site] === false) {
    await provide(ctx, site, []);
    return 0;
  }
  const listed = state.listed[site];
  // Never downloaded: leave whatever is there.
  if (listed === undefined) return 0;
  const mine = state.mine.filter((c) => c.site === site);
  const took = new Set(mine.map((c) => c.id));
  const known = new Set(listed.map((c) => c.id));
  const all = [...listed, ...mine.filter((c) => !known.has(c.id))];
  const wanted = all.filter((c) => {
    if (took.has(c.id)) return true;
    if (settings.onlyParticipated === true) return false;
    return c.kinds.length === 0 || c.kinds.some((k) => (settings[k] ?? on(k)) === true);
  });
  const result = await provide(
    ctx,
    site,
    wanted.map((c) => eventFor(site, c, took.has(c.id))),
  );
  return result.added;
}

async function download(ctx: ExtensionContext, site: Site): Promise<Contest[]> {
  const fresh = await upcoming(ctx, site);
  const before = (await seen(ctx, site)) ?? [];
  const now = Date.now() / 1000;
  const listed = new Set(fresh.map((c) => c.id));
  // Gone before it started means cancelled; gone afterwards means it has simply happened.
  const held = before.filter(
    (c) => !listed.has(c.id) && c.start <= now && c.end > now - KEEP_SECONDS,
  );
  const all = [...fresh, ...held];
  await ctx.api.storage.local.set(`seen:${site}`, all);
  return all;
}

/** What a kind is before anyone touches its setting: AtCoder's weekday contests start off. */
const on = (kind: string): boolean => kind !== 'atcoderWeekday';

interface Outcome {
  readonly added: number;
  readonly failed: readonly string[];
}

async function sync(ctx: ExtensionContext): Promise<Outcome> {
  const state = await read(ctx);
  let added = 0;
  const failed: string[] = [];
  for (const site of SITES) {
    try {
      // A site that is switched off is not contacted.
      if (state.settings[site] !== false) state.listed[site] = await download(ctx, site);
      added += await publish(ctx, site, state);
    } catch (error) {
      failed.push(NAMES[site]);
      ctx.api.log.warn(`${NAMES[site]}: ${String(error)}`);
    }
  }
  return { added, failed };
}

/** After a change of choices: redraw from what is stored, and download only what never was. */
async function redraw(ctx: ExtensionContext): Promise<void> {
  const state = await read(ctx);
  for (const site of SITES) {
    try {
      if (state.settings[site] !== false && state.listed[site] === undefined) {
        state.listed[site] = await download(ctx, site);
      }
      await publish(ctx, site, state);
    } catch (error) {
      ctx.api.log.warn(`${NAMES[site]}: ${String(error)}`);
    }
  }
}

/** A popup is a courtesy: the app limits how often they appear. */
async function say(ctx: ExtensionContext, text: string): Promise<void> {
  try {
    await ctx.api.window.showMessage(text);
  } catch (error) {
    if (!isKalendsError(error) || error.code !== 'RATE_LIMITED') throw error;
  }
}

/** What the Contests page draws. */
async function page(ctx: ExtensionContext) {
  const { settings, mine, listed } = await read(ctx);
  const rows = new Map<string, Participated & { participated: boolean }>();
  for (const c of mine) rows.set(`${c.site}/${c.id}`, { ...c, participated: true });
  for (const site of SITES) {
    for (const c of listed[site] ?? []) {
      const key = `${site}/${c.id}`;
      rows.set(key, { ...c, site, participated: rows.has(key) });
    }
  }
  return {
    sources: SITES.map((id) => ({ id, name: NAMES[id], on: settings[id] !== false })),
    onlyParticipated: settings.onlyParticipated === true,
    contests: [...rows.values()]
      .filter((c) => settings[c.site] !== false)
      .sort((a, b) => a.start - b.start)
      .map(({ site, id, title, start, end, participated }) => ({
        site,
        id,
        title,
        start,
        end,
        participated,
      })),
  };
}

export type Page = Awaited<ReturnType<typeof page>>;

export type Request =
  | { readonly type: 'load' }
  | { readonly type: 'refresh' }
  | { readonly type: 'source'; readonly site: Site; readonly on: boolean }
  | { readonly type: 'only'; readonly on: boolean }
  | {
      readonly type: 'participated';
      readonly site: Site;
      readonly id: string;
      readonly on: boolean;
    };

async function mark(ctx: ExtensionContext, site: Site, id: string, took: boolean): Promise<void> {
  const state = await read(ctx);
  const rest = state.mine.filter((c) => c.site !== site || c.id !== id);
  const found =
    state.mine.find((c) => c.site === site && c.id === id) ??
    state.listed[site]?.find((c) => c.id === id);
  if (found === undefined) return;
  state.mine = took ? [...rest, { ...found, site }] : rest;
  await ctx.api.storage.local.set('participated', state.mine);
  await publish(ctx, site, state);
}

export function activate(ctx: ExtensionContext): void {
  let queue: Promise<unknown> = Promise.resolve();
  // Everything that writes runs one at a time.
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  const show = async (): Promise<void> => {
    await ctx.api.views.postMessage(VIEW, await page(ctx));
  };
  // Whatever arrives before the next one starts shares it: switching several settings in a row
  // must not do the same work once per switch.
  const shared = <T>(work: () => Promise<T>): (() => Promise<T>) => {
    let waiting: Promise<T> | undefined;
    return () => {
      waiting ??= serial(async () => {
        waiting = undefined;
        const result = await work();
        await show();
        return result;
      });
      return waiting;
    };
  };
  const run = shared(() => sync(ctx));
  const apply = shared(() => redraw(ctx));
  const report = (error: unknown): void => {
    ctx.api.log.warn(String(error));
  };
  const update = async (): Promise<void> => {
    const { added, failed } = await run();
    const missed = failed.length > 0 ? ` Could not update: ${failed.join(', ')}.` : '';
    await say(ctx, `Contests updated. New: ${String(added)}.${missed}`);
  };

  ctx.subscriptions.push(
    ctx.api.commands.register('usen.competitive-programming.open', () =>
      ctx.api.views.reveal(VIEW),
    ),
    ctx.api.commands.register('usen.competitive-programming.sync', update),
    ctx.api.scheduler.onJob('refresh', run),
    ctx.api.settings.onDidChange(() => {
      apply().catch(report);
    }),
    ctx.api.views.onDidReceiveMessage(VIEW, async (raw) => {
      const request = raw as Request;
      if (request.type === 'load') {
        await show();
      } else if (request.type === 'refresh') {
        await update();
      } else if (request.type === 'participated') {
        await serial(async () => {
          await mark(ctx, request.site, request.id, request.on);
          await show();
        });
      } else {
        const key = request.type === 'source' ? request.site : 'onlyParticipated';
        await ctx.api.settings.update(key, request.on);
        await apply();
      }
    }),
  );
  if (ctx.activationReason === 'onInstall') run().catch(report);
}
