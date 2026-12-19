import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkName, linkRepository, ScaffoldError, scaffold } from './scaffold.js';
import { TEMPLATES, type Template } from './templates.js';

/** Where CLI output goes; injected so tests don't touch the real process streams. */
export interface Output {
  write(text: string): void;
}

export interface Io {
  readonly stdout: Output;
  readonly stderr: Output;
  /** Asks one question. Absent when there is nobody to ask. */
  readonly ask?: (question: string) => Promise<string>;
  readonly cwd: string;
  /** Runs `npm install` in a folder and says whether it worked. */
  readonly install?: (folder: string) => boolean;
}

/** A folder name as an extension name: "My Extension!" → "my-extension". */
const nameFrom = (folder: string): string =>
  basename(folder)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 40);

const HELP_HERE = `Usage: npx synqroy create-extension [folder] [options]

Makes an extension in this folder, or in [folder] if you name one.

  --template <name>    ${Object.keys(TEMPLATES).join(', ')}
  --language <ts|js>
  --publisher <name>   your publisher name
  --name <name>        the extension's name (default: the folder's name)
  --no-install         do not run npm install afterwards
  --yes                take the defaults and ask nothing
`;

const HELP = `Usage: npm create synqroy-extension <folder> [options]

  --template <name>    ${Object.keys(TEMPLATES).join(', ')}
  --language <ts|js>
  --publisher <name>   your publisher name
  --link <folder>      use a built copy of the Synqroy repository instead of npm install
  --yes                take the defaults and ask nothing
`;

/** Runs the command with `args` and returns the exit code. */
export async function main(
  args: readonly string[],
  io: Io,
  mode: { readonly here?: boolean } = {},
): Promise<number> {
  const here = mode.here === true;
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        template: { type: 'string' },
        language: { type: 'string' },
        publisher: { type: 'string' },
        link: { type: 'string' },
        name: { type: 'string' },
        'no-install': { type: 'boolean' },
        yes: { type: 'boolean', short: 'y' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (values.help === true) {
      io.stdout.write(here ? HELP_HERE : HELP);
      return 0;
    }
    const ask = values.yes === true ? undefined : io.ask;
    const choose = async (
      given: string | undefined,
      question: string,
      fallback: string,
    ): Promise<string> => {
      if (given !== undefined) return given;
      const answer = (await ask?.(`${question} (${fallback}): `))?.trim() ?? '';
      return answer === '' ? fallback : answer;
    };

    const target = here
      ? (positionals[0] ?? '.')
      : await choose(positionals[0], 'Folder for the new extension', 'my-extension');
    const folder = resolve(io.cwd, target);
    const name = here
      ? checkName('name', await choose(values.name, 'Extension name', nameFrom(folder)))
      : basename(folder);
    const publisher = checkName(
      'publisher',
      await choose(values.publisher, 'Publisher name', 'me-dev'),
    );
    const template = await choose(
      values.template,
      `Template: ${Object.keys(TEMPLATES).join(', ')}`,
      'minimal',
    );
    if (!Object.hasOwn(TEMPLATES, template)) {
      throw new ScaffoldError(`There is no template "${template}".`);
    }
    const language = await choose(values.language, 'Language: ts or js', 'ts');
    if (language !== 'ts' && language !== 'js') {
      throw new ScaffoldError('The language is "ts" or "js".');
    }
    const files = scaffold(
      folder,
      {
        publisher,
        name,
        template: template as Template,
        language: language,
      },
      new Date().getFullYear(),
      { here },
    );
    io.stdout.write(`Created ${String(files.length)} files in ${folder}\n`);
    if (values.link !== undefined) {
      const missing = linkRepository(folder, resolve(io.cwd, values.link));
      if (missing.length > 0) io.stderr.write(`Not found there: ${missing.join(', ')}\n`);
      io.stdout.write(`\n  cd ${target}\n  npm run dev\n`);
    } else {
      let installed = false;
      if (here && values['no-install'] !== true && io.install !== undefined) {
        io.stdout.write('Installing what it needs...\n');
        installed = io.install(folder);
        if (!installed) io.stderr.write('npm install did not finish. Run it yourself.\n');
      }
      const steps = [
        ...(target === '.' ? [] : [`cd ${target}`]),
        ...(installed ? [] : ['npm install']),
        ...(here ? ['npx synqroy dev'] : ['npm run dev']),
      ];
      io.stdout.write(`\nNext:\n${steps.map((s) => `  ${s}\n`).join('')}`);
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    io.stderr.write(`${error.message}\n`);
    return 2;
  }
}
