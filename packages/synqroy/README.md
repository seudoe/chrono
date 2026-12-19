# synqroy

Make extensions for the Synqroy calendar.

```sh
mkdir my-extension
cd my-extension

npm install synqroy            # get the tool
npx synqroy create-extension   # make the project files

npx synqroy dev                # try it in Synqroy while you code
npx synqroy test               # run the tests
npx synqroy build              # compile it
npx synqroy package            # make the .chx file to upload
```

In your code:

| Import             | What it is                           |
| ------------------ | ------------------------------------ |
| `synqroy/sdk`      | types and helpers for your extension |
| `synqroy/sdk/view` | the API inside a view page           |
| `synqroy/test`     | a mock of the app, for unit tests    |
| `synqroy/test/app` | run your extension in the real app   |
| `synqroy/eslint`   | lint rules                           |

`npx synqroy --help` lists every command.
