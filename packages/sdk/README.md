# @synqroy/sdk

Write Synqroy extensions in TypeScript or JavaScript. It needs no other packages at run time and
adds about 4 KB (gzipped) to a worker and 2 KB to a view.

| Import                  | Use it for                                  |
| ----------------------- | ------------------------------------------- |
| `@synqroy/sdk`          | types, `time`, `recurrence`, `SynqroyError` |
| `@synqroy/sdk/runtime`  | `runExtension(module)` in your entry file   |
| `@synqroy/sdk/view`     | `acquireViewApi()` inside a view page       |
| `@synqroy/sdk/manifest` | `defineManifest()` for build tooling        |

Start with [getting started](../../docs/dev/getting-started.md); the reference lists every
[capability](../../docs/dev/reference/capabilities.md),
[method](../../docs/dev/reference/methods.md) and
[error](../../docs/dev/reference/errors.md).

## Example

This is [`examples/codeforces.ts`](examples/codeforces.ts), which is type-checked with the package:

```ts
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
```

## Errors

```ts
try {
  await api.items.update(id, { title }, { expectedRevision });
} catch (e) {
  if (isSynqroyError(e, 'REVISION_CONFLICT')) return reload();
  throw e;
}
```

`withRetry(fn)` repeats a call after `RATE_LIMITED` or `NETWORK_TIMEOUT`.

## Limits

- `items.onDidChange` is a hint; read changes with `items.changesSince`.
- `auth.onDidChangeSessions` fires only for your own `connect` and `disconnect`.
- Request bodies are text or JSON, not binary.
- `api.ai` fails until the app has an AI service.
