# Your first Kalends extension

The Kalends packages are not on npm yet. Until they are, work from a built copy of this repository:
run `pnpm install` and `pnpm build` once, then point the scaffolder at it with `--link`.

## 1. Create

```sh
node <repo>/packages/create-kalends-extension/dist/bin.js my-extension --link <repo>
cd my-extension
```

It asks for your publisher name, a template and a language (TypeScript or JavaScript).

| Template        | What you get                                            |
| --------------- | ------------------------------------------------------- |
| `minimal`       | One command                                             |
| `item-provider` | Items from a web service, refreshed by a background job |
| `view`          | A React panel in the sidebar                            |
| `oauth`         | Sign-in with a device code, shown in the status bar     |

## 2. Run

```sh
npm run dev
```

A second Kalends window opens, marked **Extension Development Host**. It has its own data (filled
from `test/fixtures/profile.json`), never syncs, and reloads your extension when you save. Its
**Development** panel shows every call, and can run jobs, mock the network or cut it off.

## 3. Change something

`manifest.json` says what the extension is and what it may ask for. `src/extension.ts` is the code:

```ts
import { time, type ExtensionContext } from '@kalends/sdk';

export function activate({ api, subscriptions, mount }: ExtensionContext): void {
  subscriptions.push(
    api.commands.register('me.hello.add', async () => {
      const today = new Date().toISOString().slice(0, 10);
      await api.items.create({
        title: 'Hello',
        directoryId: mount?.directoryId ?? null,
        temporal: time.allDay(today),
      });
    }),
  );
}
```

## 4. Test, check, package

```sh
npm test               # unit tests against a mock of the app
npm run test:app       # the same extension in the real app
npm run validate       # what the app and the marketplace will refuse
npm run package        # a .chx file to share
```

`kalends install` opens the app on that file with the same permission screen your users see.

## What to read next

- [Concepts](concepts.md)
- [Testing](testing.md), [debugging](debugging.md), [packaging](packaging.md)
- [Views](views.md), [sync and jobs](items-and-jobs.md), [security](security.md)
- [Capabilities](reference/capabilities.md), [methods](reference/methods.md),
  [errors](reference/errors.md), [command line](reference/cli.md),
  [lint rules](reference/lint-rules.md)
- [Theming](theming.md)
