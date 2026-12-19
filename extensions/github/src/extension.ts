/** Open GitHub work as tasks: assigned issues and pull requests, and reviews asked of you. */
import {
  isSynqroyError,
  time,
  withRetry,
  type ExtensionContext,
  type ItemInput,
} from '@synqroy/sdk';
import manifest from '../manifest.json';

const SEARCH = 'https://api.github.com/search/issues?per_page=100&q=';
const STATE = 'work';
// Assigned work first: a pull request that is both is shown as yours.
const QUERIES = [
  { q: 'is:open is:issue assignee:@me archived:false', review: false },
  { q: 'is:open is:pr assignee:@me archived:false', review: false },
  { q: 'is:open is:pr review-requested:@me archived:false', review: true },
];

interface Issue {
  readonly node_id: string;
  readonly number: number;
  readonly title: string;
  readonly html_url: string;
  readonly repository_url: string;
  readonly milestone?: { readonly due_on?: string | null } | null;
}

type Seen = Record<string, { id: string; hash: string; day: string; done: boolean }>;

export const clientId = (): string => manifest.contributes.authProviders[0]?.clientId ?? '';

const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: time.zone(), dateStyle: 'short' }).format(
    new Date(),
  );

/** Every open piece of work, and whether the list is whole. */
async function openWork(
  ctx: ExtensionContext,
): Promise<{ work: Map<string, { issue: Issue; review: boolean }>; complete: boolean }> {
  const work = new Map<string, { issue: Issue; review: boolean }>();
  let complete = true;
  for (const { q, review } of QUERIES) {
    const response = await ctx.api.network.fetch(`${SEARCH}${encodeURIComponent(q)}`, {
      auth: 'github',
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`GitHub answered ${String(response.status)}.`);
    const body = (await response.json()) as {
      total_count?: number;
      incomplete_results?: boolean;
      items?: Issue[];
    };
    if (!Array.isArray(body.items)) throw new Error('GitHub did not send a list.');
    if (body.incomplete_results === true || (body.total_count ?? 0) > body.items.length) {
      complete = false;
    }
    for (const issue of body.items) {
      if (!work.has(issue.node_id)) work.set(issue.node_id, { issue, review });
    }
  }
  return { work, complete };
}

function itemFor(issue: Issue, review: boolean, day: string): ItemInput {
  const repo = issue.repository_url.split('/repos/')[1] ?? '';
  const name = `${repo}#${String(issue.number)} ${issue.title}`;
  return {
    title: `${review ? 'Review: ' : ''}${name}`.slice(0, 200),
    semanticType: 'task',
    availability: 'free',
    url: issue.html_url,
    tags: ['github'],
    temporal: time.allDay(issue.milestone?.due_on?.slice(0, 10) ?? day),
  };
}

async function sync(ctx: ExtensionContext): Promise<number> {
  const { work, complete } = await openWork(ctx);
  const seen = (await ctx.api.storage.local.get<Seen>(STATE)) ?? {};
  let added = 0;
  try {
    for (const [key, { issue, review }] of work) {
      const before = seen[key];
      const day = before?.day ?? today();
      const input = itemFor(issue, review, day);
      const hash = JSON.stringify(input);
      if (before?.hash === hash && !before.done) continue;
      // The status is sent only to reopen, so your own ticks are left alone.
      const sent: ItemInput = before?.done ? { ...input, status: 'planned' } : input;
      const item = (await withRetry(() => ctx.api.items.upsert(key, sent))) as { id: string };
      seen[key] = { id: item.id, hash, day, done: false };
      if (before === undefined) added += 1;
    }
    // Gone from a whole list means closed, merged or no longer yours.
    for (const [key, entry] of complete ? Object.entries(seen) : []) {
      if (work.has(key) || entry.done) continue;
      try {
        await withRetry(() => ctx.api.items.update(entry.id, { status: 'completed' }));
      } catch (error) {
        // You deleted it; nothing to mark.
        if (!isSynqroyError(error) || error.code !== 'NOT_FOUND') throw error;
      }
      seen[key] = { ...entry, done: true };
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

export function activate(ctx: ExtensionContext, id: string = clientId()): void {
  let running: Promise<unknown> = Promise.resolve();
  const run = (): Promise<number> => {
    const next = running.then(() => sync(ctx));
    running = next.catch(() => undefined);
    return next;
  };
  const signedIn = async (): Promise<boolean> => (await ctx.api.auth.getSession('github')) !== null;
  const background = async (): Promise<void> => {
    if (await signedIn()) await run();
  };
  const report = async (): Promise<void> => {
    const added = await run();
    await say(ctx, `GitHub is up to date. New: ${String(added)}.`);
  };
  const signIn = async (): Promise<void> => {
    if (id === '' || id.startsWith('REPLACE_')) {
      await ctx.api.window.showMessage(
        'GitHub is not set up yet: add your OAuth client ID. The README says how.',
        'warning',
      );
      return;
    }
    const includePrivate = await ctx.api.settings.get<boolean>('privateRepositories');
    await ctx.api.auth.connect('github', includePrivate ? ['repo'] : []);
    await report();
  };

  ctx.subscriptions.push(
    ctx.api.commands.register('synqroy.github.signIn', signIn),
    ctx.api.commands.register('synqroy.github.sync', async () => {
      if (await signedIn()) await report();
      else await signIn();
    }),
    ctx.api.commands.register('synqroy.github.signOut', async () => {
      await ctx.api.auth.disconnect('github');
      await say(ctx, 'Signed out of GitHub. Your tasks are kept.');
    }),
    ctx.api.scheduler.onJob('refresh', background),
  );
}
