# Items, sync and background jobs

Give every item that comes from somewhere else an `externalId`, and write it with `upsert` or
`upsertMany`. Running the same import twice then changes nothing.

```ts
import { time, type ExtensionContext } from '@kalends/sdk';

export async function importEvents(
  { api, mount }: ExtensionContext,
  events: { id: string; name: string; start: string; end: string }[],
): Promise<number> {
  const result = await api.items.upsertMany(
    events.map((event) => ({
      externalId: event.id,
      title: event.name,
      managed: true,
      directoryId: mount?.directoryId ?? null,
      temporal: time.interval(event.start, event.end, 'UTC'),
    })),
  );
  return result.failed.length;
}
```

- **Managed** items are yours to update; the user is asked before agreeing to that.
- If something disappears at the source, delete it only if you are sure the source returned
  everything.
- One batch call is far cheaper than many single calls, and stays within the rate limits.

## Jobs

Declare the job in `contributes.jobs` and handle it with `api.scheduler.onJob`. The app starts your
extension when it is due, and stops it again when it is idle, so keep nothing in memory that you
need later: use `api.storage`.

## Slow work

```ts
import type { ExtensionContext } from '@kalends/sdk';

export function importAll({ api }: ExtensionContext, pages: string[]): Promise<void> {
  return api.window.withProgress('Importing', async (report) => {
    for (const [index, url] of pages.entries()) {
      report({ percent: (index / pages.length) * 100 });
      await api.network.fetch(url);
    }
  });
}
```
