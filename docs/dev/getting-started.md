# Your first Chrono extension

A folder with a manifest and one bundled JavaScript file is a complete extension. A scaffolding
tool (`create-chrono-extension`) and a CLI are not built yet, so these steps are done by hand.

## 1. The files

```
hello/
  manifest.json
  src/extension.ts     your code
  src/main.ts          two lines that start it
```

`manifest.json` says what the extension is and what it may ask for. Check it against
[`reference/manifest.schema.json`](reference/manifest.schema.json).

```json
{
  "manifestVersion": 1,
  "id": "me.hello",
  "displayName": "Hello",
  "version": "0.1.0",
  "description": "Adds an item for today.",
  "engines": { "chrono": "^1.0.0", "api": "^1.0.0" },
  "main": "dist/extension.js",
  "platforms": ["desktop"],
  "capabilities": { "required": ["items.create"] },
  "activationEvents": ["onCommand:me.hello.add"],
  "contributes": {
    "mount": { "displayName": "Hello" },
    "commands": [{ "id": "me.hello.add", "title": "Add a hello item" }]
  }
}
```

`src/extension.ts`:

```ts
import { time, type ExtensionContext } from '@chrono/sdk';

export function activate({ api, subscriptions }: ExtensionContext) {
  subscriptions.push(
    api.commands.register('me.hello.add', async () => {
      const today = new Date().toISOString().slice(0, 10);
      await api.items.create({ title: 'Hello', temporal: time.allDay(today) });
    }),
  );
}
```

`src/main.ts`:

```ts
import { runExtension } from '@chrono/sdk/runtime';
import * as extension from './extension.js';

runExtension(extension);
```

## 2. Build

One ES module with everything inside it:

```sh
esbuild src/main.ts --bundle --format=esm --platform=browser --outfile=dist/extension.js
```

## 3. Run

From `apps/desktop`, after `pnpm run build`:

```sh
pnpm start --extensionDevelopmentPath=C:\path\to\hello
```

The folder is installed in development mode with the permissions it asks for, and installed again
whenever a file changes.

## A view

List it in `contributes.views`, ship the HTML in the folder (and name it in `ui`), and bundle its
script the same way:

```ts
import { acquireViewApi } from '@chrono/sdk/view';

const view = acquireViewApi();
view.onMessage((message) => {
  document.body.textContent = JSON.stringify(message);
});
void view.postMessage({ type: 'load' }); // your worker receives this
```

In the worker: `api.views.onDidReceiveMessage('me.hello.panel', handler)` and
`api.views.postMessage('me.hello.panel', data)`. A view can read; the worker does the writing.

## What to read next

- [Concepts](concepts.md)
- [Capabilities](reference/capabilities.md), [methods](reference/methods.md),
  [errors](reference/errors.md)
- [Theming](theming.md)
