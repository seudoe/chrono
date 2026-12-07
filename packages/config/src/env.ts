import type { z } from 'zod';

/** Thrown by {@link loadConfig} when configuration is missing or invalid. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(
    message: string,
    /** One line per problem, e.g. `GROQ_API_KEY: required`. */
    readonly problems: readonly string[],
  ) {
    super(message);
  }
}

/**
 * Parses configuration once at startup (prompt 01 §9). Pass the environment explicitly
 * (`process.env` in Node, `import.meta.env` in Vite) so this module stays platform-neutral.
 *
 * Fails fast: on any problem it throws a {@link ConfigError} whose message lists every invalid
 * variable by name. Values are never echoed, because they may be secrets.
 *
 * @example
 * const Env = z.object({ PORT: z.coerce.number().int().default(8787) });
 * const config = loadConfig(Env, process.env, 'backend');
 */
export function loadConfig<S extends z.ZodType>(
  schema: S,
  source: Readonly<Record<string, string | undefined>>,
  name = 'app',
): z.output<S> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
  throw new ConfigError(
    `Invalid ${name} configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}\nSee .env.example for every variable.`,
    problems,
  );
}
