# GitHub

Your open issues and pull requests, and reviews waiting for you, as tasks.

## One-time setup

1. On github.com open Settings → Developer settings → OAuth Apps → New OAuth App.
   Any name; homepage and callback URL can be `http://localhost`.
2. Tick **Enable Device Flow** and save.
3. Copy the **Client ID** (it is public; never copy a client secret) into
   `manifest.json` → `contributes.authProviders[0].clientId`.
4. Run `pnpm --filter @synqroy/ext-github package` and install the `.chx` file.

Then run "GitHub: Sign in".

## What it can see

Public repositories only. Turning on "Include private repositories" asks GitHub for its `repo`
permission, which also allows writing; this extension only ever reads.
