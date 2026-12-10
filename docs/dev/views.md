# Views

A view is a page in an isolated frame: no network, no Node, and no access to the app around it. It
talks to your worker by messages. Use the `view` template: React and Vite are set up there, with
accessibility lint rules.

```ts
import { acquireViewApi } from '@chrono/sdk/view';

const view = acquireViewApi(); // once per page
view.onMessage((message) => {
  document.body.textContent = JSON.stringify(message);
});
void view.postMessage({ type: 'load' }); // your worker receives this
```

In the worker: `api.views.onDidReceiveMessage(viewId, handler)` and
`api.views.postMessage(viewId, data)`. A view can read; the worker does the writing.

- Style with the `--chrono-*` variables so both themes work. See [theming](theming.md).
- A hidden view is unloaded after two minutes. Keep what it needs with `view.setState`.
- Every control needs a label, and the page must work with the keyboard alone.
