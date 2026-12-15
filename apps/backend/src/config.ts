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
  /** Where the database lives: a SQLite file here, or Postgres (Supabase, Neon …). */
  CHRONO_DB: z.enum(['sqlite', 'postgres']).default('sqlite'),
  CHRONO_DATABASE_URL: optional,
  /** Where packages and the signing key live: this disk, or Supabase Storage. */
  CHRONO_FILES: z.enum(['disk', 'supabase']).default('disk'),
  SUPABASE_URL: optional,
  SUPABASE_SERVICE_ROLE_KEY: optional,
  CHRONO_STORAGE_BUCKET: z.string().default('kalends'),
  /** How often SQLite files are copied to file storage; unset means 10 when that makes sense. */
  CHRONO_BACKUP_MINUTES: optional,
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
  /** Minutes between database backups; 0 when none are made. */
  readonly backupMinutes: number;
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
  const problems: string[] = [];
  if (e.CHRONO_DB === 'postgres' && e.CHRONO_DATABASE_URL === undefined) {
    problems.push('CHRONO_DB=postgres needs CHRONO_DATABASE_URL.');
  }
  if (e.CHRONO_FILES === 'supabase') {
    if (e.SUPABASE_URL === undefined) problems.push('CHRONO_FILES=supabase needs SUPABASE_URL.');
    if (e.SUPABASE_SERVICE_ROLE_KEY === undefined) {
      problems.push('CHRONO_FILES=supabase needs SUPABASE_SERVICE_ROLE_KEY.');
    }
  }
  const minutes =
    e.CHRONO_BACKUP_MINUTES === undefined ? undefined : Number(e.CHRONO_BACKUP_MINUTES);
  if (minutes !== undefined && !(Number.isInteger(minutes) && minutes >= 0)) {
    problems.push('CHRONO_BACKUP_MINUTES must be a whole number of minutes (0 turns it off).');
  }
  if (problems.length > 0) throw new Error(`Invalid server settings.\n${problems.join('\n')}`);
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
    backupMinutes: minutes ?? (e.CHRONO_DB === 'sqlite' && e.CHRONO_FILES === 'supabase' ? 10 : 0),
    adminEmails: (e.CHRONO_ADMIN_EMAILS ?? '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a !== ''),
  };
}
