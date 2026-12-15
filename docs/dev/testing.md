# Testing

## Unit tests: a mock of the app

`createMockContext` runs the app's own permission, validation and recurrence rules in memory, so a
test that passes here does not fail in the app for a rule.

```ts
import { createMockContext } from '@kalends/test';
import type { ExtensionContext } from '@kalends/sdk';

export async function check(activate: (ctx: ExtensionContext) => void): Promise<number> {
  const { ctx, host } = createMockContext({
    fixture: 'test/fixtures/profile.json',
    network: { mocks: 'test/fixtures/network' },
    clock: '2026-12-06T10:00:00+05:30',
    zone: 'Asia/Kolkata',
  });
  activate(ctx);
  await host.commands.execute('me.thing.sync');
  await host.clock.advance('PT6H');
  await host.scheduler.runDue();
  await host.revoke('network'); // now see how your command copes
  const mine = host.items.list({ managedBy: 'self' }).length;
  await host.dispose();
  return mine;
}
```

Also on `host`: `notifications.shown`, `messages`, `logs`, `statusBar.items()`,
`network.requests`, `rpcLog`, `views.send` and `views.messagesTo`, `answer` for questions your
extension asks, and `failNext(method, code)` to make one call fail.

## Network mocks

A JSON file (or folder of them) with a list like this. The Development panel uses the same files.

```json
[{ "url": "https://api.example.com/events*", "status": 200, "body": [], "delayMs": 0 }]
```

`"fail": "offline"` or `"timeout"` makes the request fail instead.

## Tests in the real app

Put them in `test/driver` and run `kalends test --driver`. Each launch gets an empty, temporary
profile.

```ts
import { launchApp } from '@kalends/test/app';

export async function smoke(): Promise<string[]> {
  const app = await launchApp();
  await app.executeCommand('me.thing.sync');
  await app.waitForIdle();
  const titles = (await app.items.list()).map((item) => item.title);
  await app.close();
  return titles;
}
```

`app` also has `setCapabilities`, `network.mock`, `network.offline`, `runJob`, `reload`,
`entries` and `getViewFrame(viewId)`, which returns a Playwright frame. `kalends test --headless`
keeps the window hidden. The app's clock cannot be moved from a test; use the mock for that.
