# @kalends/web

Kalends in the browser: the same screens, data rules and extension runtime as the desktop app
(`@kalends/app`), served by the Kalends server.

## Run it

From the repository root:

```sh
pnpm start:local
```

Then open <http://127.0.0.1:8787/>. Create an account with a name, email and password, or use an
email code (printed in that terminal), or Google once a client is configured (below). Use the same account in the desktop app and the two
stay in step.

## Sign in with Google

1. In the Google Cloud console create an OAuth client of type "Web application".
2. Authorised redirect URI: `http://127.0.0.1:8787/api/auth/user/callback/google`
3. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/backend/.env.local`.
4. Start the server again. The sign-in page now shows "Continue with Google", for the desktop app
   as well.

## How it differs from the desktop

| Thing              | In the browser                                                               |
| ------------------ | ---------------------------------------------------------------------------- |
| Database           | SQLite (WebAssembly) in the browser's private storage                        |
| Tabs               | One tab at a time; a second waits for the first to close                     |
| Extensions         | Install `.chx` files. Views are not shown; jobs run only while a tab is open |
| Extension requests | Made by the server, so they need a signed-in account and `https`             |
| Extension sign-in  | Device codes work; loopback redirects do not                                 |
| Not there          | Screen capture, tray, global shortcuts, system start, local backups          |

## Scripts

| Script           | What it does          |
| ---------------- | --------------------- |
| `pnpm build`     | Vite build to `dist/` |
| `pnpm typecheck` | `tsc --noEmit`        |
| `pnpm lint`      | ESLint, zero warnings |
| `pnpm test`      | Vitest with coverage  |
