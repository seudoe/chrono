/** Upcoming Codeforces contests as provided events: the same list for everyone, fetched again. */
import { isKalendsError, time, type ExtensionContext, type ProvidedEvent } from 'kalends/sdk';

const LIST = 'https://codeforces.com/api/contest.list?gym=false';
const COLLECTION = 'contests';
/** Before 1.2.0 each contest was an ordinary event, remembered under this key. */
const OLD_STATE = 'contests';

interface Contest {
  readonly id: number;
  readonly name: string;
  readonly phase: string;
  readonly startTimeSeconds?: number;
  readonly durationSeconds: number;
}

export function kinds(name: string): string[] {
  if (/educational/i.test(name)) return ['educational'];
  const divisions = [...name.matchAll(/Div\.\s*([1-4])/g)].map((m) => `div${String(m[1])}`);
  return divisions.length > 0 ? divisions : ['other'];
}

async function upcoming(ctx: ExtensionContext): Promise<Contest[]> {
  const response = await ctx.api.network.fetch(LIST);
  if (!response.ok) throw new Error(`Codeforces answered ${String(response.status)}.`);
  const body = (await response.json()) as { status?: string; result?: Contest[] };
  if (body.status !== 'OK' || !Array.isArray(body.result)) {
    throw new Error('Codeforces did not send a contest list.');
  }
  return body.result.filter((c) => c.phase === 'BEFORE' && c.startTimeSeconds !== undefined);
}

function eventFor(c: Contest): ProvidedEvent {
  const start = c.startTimeSeconds ?? 0;
  return {
    id: `cf-${String(c.id)}`,
    title: c.name.slice(0, 200),
    semanticType: 'event',
    url: `https://codeforces.com/contests/${String(c.id)}`,
    tags: ['codeforces'],
    temporal: time.interval(
      time.fromEpochSeconds(start),
      time.fromEpochSeconds(start + c.durationSeconds),
      time.zone(),
    ),
  };
}

/** Removes the ordinary events an older version made, once; the contests come back as provided. */
async function retireOldEvents(ctx: ExtensionContext): Promise<void> {
  const old = await ctx.api.storage.local.get<Record<string, { id: string }>>(OLD_STATE);
  if (old === null) return;
  for (const { id } of Object.values(old)) {
    try {
      await ctx.api.items.delete([id]);
    } catch (error) {
      // The person may have deleted it already.
      if (!isKalendsError(error) || error.code !== 'NOT_FOUND') throw error;
    }
  }
  await ctx.api.storage.local.delete(OLD_STATE);
}

async function sync(ctx: ExtensionContext): Promise<number> {
  const contests = await upcoming(ctx);
  const settings = await ctx.api.settings.getAll();
  const wanted = contests.filter((c) => kinds(c.name).some((kind) => settings[kind] !== false));
  await retireOldEvents(ctx);
  // Everything switched off is a real answer; an empty list from Codeforces is not.
  const result = await ctx.api.provided.set(COLLECTION, wanted.map(eventFor), {
    allowEmpty: contests.length > 0,
  });
  return result.added;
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
    ctx.api.commands.register('usen.codeforces.sync', async () => {
      const added = await run();
      await say(ctx, `Codeforces is up to date. New: ${String(added)}.`);
    }),
    ctx.api.scheduler.onJob('refresh', run),
    ctx.api.settings.onDidChange(quietly),
  );
  if (ctx.activationReason === 'onInstall') quietly();
}
