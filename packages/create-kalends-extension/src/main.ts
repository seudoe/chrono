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
}

const HELP = `Usage: npm create kalends-extension <folder> [options]

  --template <name>    ${Object.keys(TEMPLATES).join(', ')}
  --language <ts|js>
  --publisher <name>   your publisher name
  --link <folder>      use a built copy of the Kalends repository instead of npm install
  --yes                take the defaults and ask nothing
`;

/** Runs the command with `args` and returns the exit code. */
export async function main(args: readonly string[], io: Io): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        template: { type: 'string' },
        language: { type: 'string' },
        publisher: { type: 'string' },
        link: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (values.help === true) {
      io.stdout.write(HELP);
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

    const target = await choose(positionals[0], 'Folder for the new extension', 'my-extension');
    const folder = resolve(io.cwd, target);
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
        name: basename(folder),
        template: template as Template,
        language: language,
      },
      new Date().getFullYear(),
    );
    io.stdout.write(`Created ${String(files.length)} files in ${folder}\n`);
    if (values.link !== undefined) {
      const missing = linkRepository(folder, resolve(io.cwd, values.link));
      if (missing.length > 0) io.stderr.write(`Not found there: ${missing.join(', ')}\n`);
      io.stdout.write(`\n  cd ${target}\n  npm run dev\n`);
    } else {
      io.stdout.write(`\n  cd ${target}\n  npm install\n  npm run dev\n`);
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    io.stderr.write(`${error.message}\n`);
    return 2;
  }
}
