/** Server settings from the environment (and `apps/backend/.env` when present). */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === '' ? undefined : v));
const count = (fallback: number) => z.coerce.number().int().nonnegative().default(fallback);
const singleKey = optional.refine((v) => v?.includes(',') !== true, {
  error: 'Give exactly one key. The server does not rotate between keys or accounts.',
});

const EnvSchema = z.object({
  CHRONO_HOST: z.string().default('127.0.0.1'),
  CHRONO_PORT: count(8787),
  CHRONO_DATA_DIR: z.string().default('data'),
  CHRONO_PUBLIC_URL: optional,
  CHRONO_SECRET: optional,
  /** The one person who approves extensions in the store. */
  CHRONO_ADMIN_EMAIL: optional.transform((v) => v?.toLowerCase()),
  /** How often a public server calls itself; 0 turns that off. */
  CHRONO_KEEP_ALIVE_MINUTES: count(10),
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  GITHUB_CLIENT_ID: optional,
  GITHUB_CLIENT_SECRET: optional,
  LINKEDIN_CLIENT_ID: optional,
  LINKEDIN_CLIENT_SECRET: optional,
  /** Addresses that may sign in to /admin, comma separated. */
  CHRONO_ADMIN_EMAILS: optional,
  CHRONO_SMTP_HOST: optional,
  CHRONO_SMTP_PORT: count(465),
  CHRONO_SMTP_USER: optional,
  CHRONO_SMTP_PASSWORD: optional,
  CHRONO_MAIL_FROM: optional,
  GROQ_API_KEY: singleKey,
  GROQ_API_KEYS: optional,
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  GEMINI_API_KEY: singleKey,
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  /** Tried when the model above is busy or limited. */
  GEMINI_FALLBACK_MODEL: z.string().default('gemini-3.5-flash-lite'),
  AI_DAILY_ASSISTANT: count(50),
  AI_DAILY_CAPTURE: count(20),
  AI_DAILY_VOICE: count(100),
  AI_DAILY_EXTENSION: count(20),
  AI_DAILY_ALL_USERS: count(2000),
});

export type Config = Omit<z.infer<typeof EnvSchema>, 'CHRONO_DATA_DIR'> & {
  readonly dataDir: string;
  readonly publicUrl: string;
  readonly secret: string;
  /** The addresses of CHRONO_ADMIN_EMAILS, small letters. */
  readonly adminEmails: readonly string[];
  /** Neither listening to nor published for other computers. */
  readonly localOnly: boolean;
};

/** A secret generated on first start, so a local server needs no setup. */
function storedSecret(dir: string): string {
  const file = join(dir, 'secret');
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    const secret = randomBytes(48).toString('base64url');
    writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid server settings.\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  const firstListed = e.GROQ_API_KEYS?.split(',')[0]?.trim();
  const dataDir = resolve(e.CHRONO_DATA_DIR);
  mkdirSync(dataDir, { recursive: true });
  const publicUrl = e.CHRONO_PUBLIC_URL ?? `http://127.0.0.1:${String(e.CHRONO_PORT)}`;
  return {
    ...e,
    GROQ_API_KEY: e.GROQ_API_KEY ?? (firstListed === '' ? undefined : firstListed),
    dataDir,
    publicUrl,
    localOnly: [e.CHRONO_HOST, new URL(publicUrl).hostname].every((h) =>
      ['127.0.0.1', 'localhost', '::1'].includes(h),
    ),
    secret: e.CHRONO_SECRET ?? storedSecret(dataDir),
    adminEmails: (e.CHRONO_ADMIN_EMAILS ?? '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a !== ''),
  };
}
