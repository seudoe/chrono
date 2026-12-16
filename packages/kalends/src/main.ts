/**
 * The `kalends` command: `create-extension` comes from the scaffolder, everything else from the
 * CLI. This package only puts the two behind one name.
 */
import { main as cli } from '@kalends/cli';
import { createExtension } from 'create-kalends-extension';

export interface Io {
  readonly stdout: { write(text: string): void };
  readonly stderr: { write(text: string): void };
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly ask?: (question: string) => Promise<string>;
  readonly install: (folder: string) => boolean;
}

export async function main(argv: readonly string[], io: Io, version: string): Promise<number> {
  const [name, ...rest] = argv;
  if (name === 'create-extension') return await createExtension(rest, io, { here: true });
  if (name === '--version') {
    io.stdout.write(`${version}\n`);
    return 0;
  }
  if (name === undefined || name === '--help' || name === 'help') {
    io.stdout.write(`kalends ${version}

Usage: npx kalends <command> [options]

  create-extension   Make a new extension in this folder.
  dev                Run your extension in Kalends, reloading as you edit.
  test               Run your tests.
  build              Compile your extension into dist/.
  validate           Check for anything Kalends or the store would refuse.
  package            Make the .chx file you upload or share.
  install <file>     Open Kalends to install a .chx file.
  login --token <t>  Save your publishing token from the website.
  publish            Upload your extension to the store.
  doctor             Check your setup and say how to fix it.
  info               Show versions and paths.

Help for one command: npx kalends <command> --help
`);
    return 0;
  }
  return await cli(argv, io);
}
