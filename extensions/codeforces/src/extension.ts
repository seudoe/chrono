/** Upcoming Codeforces contests as events, with a reminder before each. */
import {
  isKalendsError,
  time,
  withRetry,
  type ExtensionContext,
  type ItemInput,
} from '@kalends/sdk';

const LIST = 'https://codeforces.com/api/contest.list?gym=false';
const STATE = 'contests';

interface Contest {
  readonly id: number;
  readonly name: string;
  readonly phase: string;
  readonly startTimeSeconds?: number;
  readonly durationSeconds: number;
}

/** What was last written for each contest, so unchanged ones are left alone. */
type Seen = Record<string, { id: string; hash: string; start: number }>;

export function kinds(name: string): string[] {
  if (/educational/i.test(name)) return ['educational'];
  const divisions = [...name.matchAll(/Div\.\s*([1-4])/g)].map((m) => `div${String(m[1])}`);
  return divisions.length > 0 ? divisions : ['other'];
}

const duration = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `-PT${hours > 0 ? `${String(hours)}H` : ''}${rest > 0 ? `${String(rest)}M` : ''}`;
};

async function upcoming(ctx: ExtensionContext): Promise<Contest[]> {
  const response = await ctx.api.network.fetch(LIST);
  if (!response.ok) throw new Error(`Codeforces answered ${String(response.status)}.`);
  const body = (await response.json()) as { status?: string; result?: Contest[] };
  if (body.status !== 'OK' || !Array.isArray(body.result)) {
    throw new Error('Codeforces did not send a contest list.');
  }
  return body.result.filter((c) => c.phase === 'BEFORE' && c.startTimeSeconds !== undefined);
}

function itemFor(c: Contest, start: number): ItemInput {
  const from = time.fromEpochSeconds(start);
  const url = `https://codeforces.com/contests/${String(c.id)}`;
  return {
    title: c.name.slice(0, 200),
    semanticType: 'event',
    url,
    tags: ['codeforces'],
    temporal: time.interval(from, time.fromEpochSeconds(start + c.durationSeconds), time.zone()),
  };
}

/** Removes one of our items; the user may already have done it. */
async function remove(ctx: ExtensionContext, id: string): Promise<void> {
  try {
    await withRetry(() => ctx.api.items.delete([id]));
  } catch (error) {
    if (!isKalendsError(error) || error.code !== 'NOT_FOUND') throw error;
  }
}

async function sync(ctx: ExtensionContext): Promise<number> {
  const contests = await upcoming(ctx);
  const settings = await ctx.api.settings.getAll();
  const minutes = Number(settings.reminderMinutes ?? 30);
  const seen = (await ctx.api.storage.local.get<Seen>(STATE)) ?? {};
  const wanted = new Set<string>();
  let added = 0;

  try {
    for (const c of contests) {
      if (!kinds(c.name).some((kind) => settings[kind] !== false)) continue;
      const key = String(c.id);
      wanted.add(key);
      const start = c.startTimeSeconds ?? 0;
      const input = itemFor(c, start);
      const hash = JSON.stringify([input, minutes]);
      const before = seen[key];
      if (before?.hash === hash) continue;
      const item = (await withRetry(() => ctx.api.items.upsert(key, input))) as { id: string };
      const alerts =
        minutes > 0
          ? [{ trigger: { type: 'relative', anchor: 'start', offset: duration(minutes) } }]
          : [];
      try {
        await withRetry(() => ctx.api.alerts.set(item.id, alerts));
      } catch (error) {
        // The person deleted this contest: leave it be.
        if (!isKalendsError(error) || error.code !== 'NOT_FOUND') throw error;
      }
      seen[key] = { id: item.id, hash, start };
      if (before === undefined) added += 1;
    }
    // Anything still ahead that is no longer wanted was cancelled or switched off.
    for (const [key, entry] of Object.entries(seen)) {
      if (wanted.has(key) || entry.start * 1000 <= Date.now()) continue;
      await remove(ctx, entry.id);
      Reflect.deleteProperty(seen, key);
    }
  } finally {
    // Kept even after a failure, so finished work is not repeated.
    await ctx.api.storage.local.set(STATE, seen);
  }
  return added;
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
  // One at a time: the job, the command and a settings change may arrive together.
  const run = (): Promise<number> => {
    const next = running.then(() => sync(ctx));
    running = next.catch(() => undefined);
    return next;
  };
  const quietly = (): void => {
    run().catch((error: unknown) => {
      ctx.api.log.warn(String(error));
    });
  };

  ctx.subscriptions.push(
    ctx.api.commands.register('kalends.codeforces.sync', async () => {
      const added = await run();
      await say(ctx, `Codeforces is up to date. New: ${String(added)}.`);
    }),
    ctx.api.scheduler.onJob('refresh', run),
    ctx.api.settings.onDidChange(quietly),
  );
  if (ctx.activationReason === 'onInstall') quietly();
}
