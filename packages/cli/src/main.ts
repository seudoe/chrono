import { COMMANDS, type Args, type Command, type Context } from './commands.js';
import { CliError, line, type Io } from './output.js';
import { VERSION } from './version.js';

export function parseArgs(argv: readonly string[], command: Command): Args {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const [name = '', inline] = arg.slice(2).split(/=(.*)/s);
    const option = command.options.find((o) => o.name === name);
    if (option === undefined) {
      throw new CliError(`Unknown option --${name}. See: synqroy ${command.name} --help`);
    }
    if (option.value === undefined) {
      if (inline !== undefined) throw new CliError(`--${name} takes no value.`);
      flags.set(name, true);
      continue;
    }
    const value = inline ?? argv[++i];
    if (value === undefined) throw new CliError(`--${name} needs a ${option.value}.`);
    flags.set(name, value);
  }
  return { positional, flags };
}

export function help(command?: Command): string {
  if (command === undefined) {
    const rows = COMMANDS.map((c) => `  ${c.name.padEnd(10)} ${c.summary}`).join('\n');
    return `synqroy ${VERSION}\n\nUsage: synqroy <command> [options]\n\n${rows}\n\nHelp for one command: synqroy <command> --help`;
  }
  const rows = command.options
    .map(
      (o) =>
        `  ${`--${o.name}${o.value === undefined ? '' : ` <${o.value}>`}`.padEnd(22)} ${o.help}`,
    )
    .join('\n');
  const usage = `Usage: synqroy ${command.usage ?? command.name}${rows === '' ? '' : ' [options]'}`;
  return `${command.summary}\n\n${usage}${rows === '' ? '' : `\n\n${rows}`}`;
}

/** Runs the command and returns the exit code. */
export async function main(
  argv: readonly string[],
  io: Io & Pick<Context, 'launch' | 'signal'>,
): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === '--help' || name === 'help') {
    line(io.stdout, help());
    return 0;
  }
  if (name === '--version') {
    line(io.stdout, VERSION);
    return 0;
  }
  const command = COMMANDS.find((c) => c.name === name);
  if (command === undefined) {
    line(io.stderr, `Unknown command "${name}".\n\n${help()}`);
    return 1;
  }
  if (rest.includes('--help')) {
    line(io.stdout, help(command));
    return 0;
  }
  try {
    return await command.run({ ...io, args: parseArgs(rest, command) });
  } catch (e) {
    if (e instanceof CliError) {
      line(io.stderr, e.message);
      return e.exitCode;
    }
    line(
      io.stderr,
      `Unexpected problem: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`,
    );
    return 1;
  }
}
