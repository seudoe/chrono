# kalends

Make extensions for the Kalends calendar.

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

In your code:

| Import             | What it is                           |
| ------------------ | ------------------------------------ |
| `kalends/sdk`      | types and helpers for your extension |
| `kalends/sdk/view` | the API inside a view page           |
| `kalends/test`     | a mock of the app, for unit tests    |
| `kalends/test/app` | run your extension in the real app   |
| `kalends/eslint`   | lint rules                           |

`npx kalends --help` lists every command.
