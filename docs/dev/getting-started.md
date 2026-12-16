# Your first Kalends extension

You need [Node.js](https://nodejs.org) 22 or newer, and the Kalends desktop app to see your
extension running. Everything else comes in one npm package: `kalends`.

## The whole thing

```sh
mkdir my-extension
cd my-extension

npm install kalends            # get the tool
npx kalends create-extension   # make the project files

npx kalends dev                # try it in Kalends while you code
npx kalends test               # run the tests
npx kalends build              # compile it
npx kalends package            # make the .chx file to upload
```

The first two commands are run once, when you start a new extension. The rest are what you use
every day.

> `kalends` is not on npm yet. Until it is, pack it from a copy of the repository
> (`pnpm install`, `pnpm build`, then `pnpm pack` in `packages/kalends`) and install that file
> instead: `npm install path/to/kalends-0.1.0.tgz`. Every other step is the same.

## 1. Install

```sh
mkdir my-extension
cd my-extension
npm install kalends
```

This downloads the tool into `node_modules` and creates a `package.json` to remember it. `npx`
runs a command from there, which is why the commands start with `npx kalends`.

If you would rather type `kalends build` without the `npx`, install it once for your whole
computer with `npm install -g kalends`. We recommend the per-project install: each extension then
keeps the version it was written for.

## 2. Create

```sh
npx kalends create-extension
```

It asks for a name, your publisher name, a template and a language (TypeScript or JavaScript),
writes the files into the folder you are in, adds what it needs to your `package.json` and runs
`npm install`. It never replaces your code: if a file it wants to write is already there, it stops
and tells you.

| Template        | What you get                                            |
| --------------- | ------------------------------------------------------- |
| `minimal`       | One command                                             |
| `item-provider` | Items from a web service, refreshed by a background job |
| `view`          | A React panel in the sidebar                            |
| `oauth`         | Sign-in with a device code, shown in the status bar     |

You get:

```text
my-extension/
  manifest.json      what the extension is called and what it may ask for
  src/extension.ts   your code
  test/              tests that already pass
  assets/icon.png    its icon
  package.json
```

## 3. Run it

```sh
npx kalends dev
```

A second Kalends window opens, marked **Extension Development Host**. It has its own data (filled
from `test/fixtures/profile.json`), never syncs, and reloads your extension when you save. Its
**Development** panel shows every call, and can run jobs, mock the network or cut it off.

## 4. Change something

`manifest.json` says what the extension is and what it may ask for. `src/extension.ts` is the code:

```ts
import { time, type ExtensionContext } from 'kalends/sdk';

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

Save, and the development window reloads it.

## 5. Test, build, package

| Command                     | What it does                                              |
| --------------------------- | --------------------------------------------------------- |
| `npx kalends test`          | Unit tests, against a mock of the app. Takes a second.    |
| `npx kalends test --driver` | Tests that open the real app and use your extension in it |
| `npx kalends build`         | Compiles your code into `dist/`                           |
| `npx kalends validate`      | Lists anything the app or the store would refuse          |
| `npx kalends package`       | Builds, validates and writes `my-extension-0.1.0.chx`     |

The `.chx` file is your extension. Upload it on the website under **Developer**, or try it first
with `npx kalends install my-extension-0.1.0.chx`, which shows the same permission screen your
users will see.

## What to read next

- [Concepts](concepts.md)
- [Testing](testing.md), [debugging](debugging.md), [packaging](packaging.md)
- [Views](views.md), [sync and jobs](items-and-jobs.md), [security](security.md)
- [Capabilities](reference/capabilities.md), [methods](reference/methods.md),
  [errors](reference/errors.md), [command line](reference/cli.md),
  [lint rules](reference/lint-rules.md)
- [Theming](theming.md)
