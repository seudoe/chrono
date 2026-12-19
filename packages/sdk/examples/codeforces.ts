/** The worked example from the README: keep upcoming Codeforces contests in the calendar. */
import { time, type ExtensionContext } from '@synqroy/sdk';

interface Contest {
  id: number;
  name: string;
  phase: string;
  startTimeSeconds?: number;
  durationSeconds: number;
}

export function activate(ctx: ExtensionContext): void {
  const { items, network, commands, scheduler, log, notifications } = ctx.api;

  async function sync(signal?: AbortSignal): Promise<void> {
    const res = await network.fetch('https://codeforces.com/api/contest.list?gym=false', {
      signal,
    });
    const body = (await res.json()) as { status: string; result: Contest[] };
    if (body.status !== 'OK') throw new Error(`Codeforces API returned ${body.status}`);

    const upcoming = body.result.flatMap((c) =>
      c.phase === 'BEFORE' && c.startTimeSeconds !== undefined
        ? [{ ...c, start: c.startTimeSeconds }]
        : [],
    );
    const result = await items.upsertMany(
      upcoming.map((c) => ({
        externalId: String(c.id),
        title: c.name,
        semanticType: 'event',
        temporal: time.interval(
          time.fromEpochSeconds(c.start),
          time.fromEpochSeconds(c.start + c.durationSeconds),
          'UTC',
        ),
        availability: 'free',
        metadata: { contestId: c.id, url: `https://codeforces.com/contests/${String(c.id)}` },
        metadataVisibility: 'public',
      })),
    );
    const added = String(result.created.length);
    log.info(`Synced: ${added} new, ${String(result.updated.length)} updated`);
    if (result.created.length > 0) {
      await notifications.show({ title: 'New Codeforces contests', body: `${added} added` });
    }
  }

  ctx.subscriptions.push(
    commands.register('example.codeforces.sync', () => sync()),
    scheduler.onJob('contest-sync', ({ signal }) => sync(signal)),
  );
}
