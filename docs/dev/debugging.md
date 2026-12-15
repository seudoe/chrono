# Debugging

Open the project in VS Code and press **F5** (`Debug extension`). It runs `kalends dev` and attaches
to the app on port 9333. Breakpoints in `src/` bind through source maps. For a view, also start
`Debug view` once the view is open.

Your logic runs in a worker inside a hidden page, so `launch.json` targets that page
(`urlFilter: "kalends-ext://<id>/__host/*"`) and the debugger follows it into the worker.

A reload replaces that page. If your breakpoints stop binding after a reload, restart the debug
session.

Without VS Code: open `kalends://inspect` in a Chromium browser, or press **Open DevTools** in the
Development panel.

The same panel lists every call your extension made with its parameters and result (secrets are
hidden), and warns when one method is called in a tight loop.
