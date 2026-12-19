# Security and privacy

What an extension cannot do, and why:

| Blocked                        | Use instead                                      |
| ------------------------------ | ------------------------------------------------ |
| `fetch`, `XMLHttpRequest`      | `api.network.fetch`, to origins in your manifest |
| `eval`, `new Function`         | Ship the code in the package                     |
| Node modules                   | The `api` object                                 |
| Private and local addresses    | A public HTTPS server                            |
| Reading another extension      | Nothing: each one is separate                    |
| Reading tokens from `api.auth` | `network.fetch(url, { auth: 'provider' })`       |

- List every server in `network.origins`, and say in `privacy.transmits` what you send there.
- Ask only for what you use. Put the rest in `capabilities.optional` and call
  `api.permissions.request` at the moment you need it.
- Keep secrets in `api.secrets`, never in `storage` or in the package. `synqroy package` refuses
  files that look like they contain a key.
- Notifications are rate-limited, and a user who is annoyed turns the whole extension off.
