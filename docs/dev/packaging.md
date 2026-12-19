# Packaging and versions

`kalends package` validates, builds for production and writes `<name>-<version>.chx`. Packaging the
same files twice gives the same bytes. README, CHANGELOG and LICENSE go in, and third-party
licences are collected into a notices file.

- Raise `version` (SemVer) for every release.
- `engines.api` is the extension API you were written for; the app refuses a different major.
- While Kalends is unreleased the app's own version is `0.0.0`, so templates say
  `engines.kalends: ">=0.0.0"`.
- You can share the file, and the user installs it from the Extensions page, or publish it.

## Publishing

1. Open `<your server>/dev`, sign up as a developer and choose your publisher name. Your extension ids
   start with it.
2. Upload the `.chx` there, or make a publishing token and run
   `npx kalends login --token <token>` once, then `npx kalends publish` from the project.
3. An admin approves each version. Rejections say why on your extension's page under `/dev`.

`login` uses `https://kalends.onrender.com`. For another server, such as one you run yourself, add
`--server <address>`, for example `--server http://127.0.0.1:8787`.

Installed copies update by themselves, unless a version adds a required permission or a website; then
the user is asked first.

## Shared data

Public addresses that give everyone the same answer can be fetched once by the server:

```json
"sharedData": [{ "url": "https://example.com/api/list", "maxAgeMinutes": 60 }]
```

The address must be inside `network.origins`. Your code does not change: a plain
`network.fetch` of that exact address, with no authorization or cookie header, gets the kept answer
(at most 2 MB), and falls back to a direct request when the server cannot help.
