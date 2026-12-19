/** Holidays of India from Google's public calendar, as all-day entries. */
import {
  isSynqroyError,
  time,
  withRetry,
  type ExtensionContext,
  type ItemInput,
} from '@synqroy/sdk';

const FEED =
  'https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics';
const STATE = 'holidays';

export interface Holiday {
  readonly uid: string;
  readonly name: string;
  readonly start: string;
  readonly end: string;
  readonly public: boolean;
}

type Seen = Record<string, { id: string; hash: string }>;

const day = (compact: string): string =>
  `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

const plain = (value: string): string => value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** Only what this feed uses: whole-day events with a name and a kind. */
export function readCalendar(ics: string): Holiday[] {
  // Long lines are folded: a leading space continues the line above.
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const found: Holiday[] = [];
  let event: Map<string, string> | undefined;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') event = new Map();
    else if (line === 'END:VEVENT') {
      const uid = event?.get('UID');
      const name = event?.get('SUMMARY');
      const start = event?.get('DTSTART');
      if (uid !== undefined && name !== undefined && /^\d{8}$/.test(start ?? '')) {
        const first = day(start ?? '');
        const last = event?.get('DTEND');
        found.push({
          uid,
          name: plain(name),
          start: first,
          end: /^\d{8}$/.test(last ?? '') ? day(last ?? '') : '',
          public: event?.get('DESCRIPTION')?.startsWith('Public holiday') === true,
        });
      }
      event = undefined;
    } else if (event !== undefined) {
      const colon = line.indexOf(':');
      const name = line.slice(0, colon).split(';')[0] ?? '';
      if (colon > 0) event.set(name, line.slice(colon + 1));
    }
  }
  return found;
}

const itemFor = (h: Holiday): ItemInput => ({
  title: h.name.slice(0, 200),
  semanticType: 'event',
  availability: 'free',
  tags: [h.public ? 'holiday' : 'observance'],
  temporal: time.allDay(h.start, h.end > h.start ? h.end : undefined),
});

async function sync(ctx: ExtensionContext): Promise<number> {
  const response = await ctx.api.network.fetch(FEED);
  if (!response.ok) throw new Error(`The holiday calendar answered ${String(response.status)}.`);
  const holidays = readCalendar(await response.text());
  if (holidays.length === 0) throw new Error('The holiday calendar was empty.');

  const observances = await ctx.api.settings.get<boolean>('observances');
  const year = new Date().getFullYear();
  const [from, to] = [`${String(year)}-01-01`, `${String(year + 2)}-01-01`];
  const seen = (await ctx.api.storage.local.get<Seen>(STATE)) ?? {};
  // Listed by the feed but switched off. Old years are not in this set, so they stay.
  const unwanted = new Set<string>();
  let added = 0;

  try {
    for (const h of holidays) {
      if (h.start < from || h.start >= to) continue;
      if (!h.public && !observances) {
        unwanted.add(h.uid);
        continue;
      }
      const input = itemFor(h);
      const hash = JSON.stringify(input);
      const before = seen[h.uid];
      if (before?.hash === hash) continue;
      const item = (await withRetry(() => ctx.api.items.upsert(h.uid, input))) as { id: string };
      seen[h.uid] = { id: item.id, hash };
      if (before === undefined) added += 1;
    }
    for (const [uid, entry] of Object.entries(seen)) {
      if (!unwanted.has(uid)) continue;
      try {
        await withRetry(() => ctx.api.items.delete([entry.id]));
      } catch (error) {
        if (!isSynqroyError(error) || error.code !== 'NOT_FOUND') throw error;
      }
      Reflect.deleteProperty(seen, uid);
    }
  } finally {
    await ctx.api.storage.local.set(STATE, seen);
  }
  return added;
}

/** A popup is a courtesy: the app limits how often they appear. */
async function say(ctx: ExtensionContext, text: string): Promise<void> {
  try {
    await ctx.api.window.showMessage(text);
  } catch (error) {
    if (!isSynqroyError(error) || error.code !== 'RATE_LIMITED') throw error;
  }
}

export function activate(ctx: ExtensionContext): void {
  let running: Promise<unknown> = Promise.resolve();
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
    ctx.api.commands.register('synqroy.indian-holidays.sync', async () => {
      const added = await run();
      await say(ctx, `Holidays are up to date. New: ${String(added)}.`);
    }),
    ctx.api.scheduler.onJob('refresh', run),
    ctx.api.settings.onDidChange(quietly),
  );
  if (ctx.activationReason === 'onInstall') quietly();
}
