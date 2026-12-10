# Packaging and versions

`chrono package` validates, builds for production and writes `<name>-<version>.chx`. Packaging the
same files twice gives the same bytes. README, CHANGELOG and LICENSE go in, and third-party
licences are collected into a notices file.

- Raise `version` (SemVer) for every release.
- `engines.api` is the extension API you were written for; the app refuses a different major.
- While Chrono is unreleased the app's own version is `0.0.0`, so templates say
  `engines.chrono: ">=0.0.0"`.
- Publishing to a marketplace is not built yet. Share the file; the user installs it from the
  Extensions page and sees the permissions you ask for.
