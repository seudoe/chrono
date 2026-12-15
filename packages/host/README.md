# @kalends/host

The extension host's rules without Electron: the data an extension may read and write, permission
checks, request routing, rate limits and the network guard. The desktop app runs it, and the mock
host in `@kalends/test` runs the same code, so a test cannot pass there and fail in the app.
