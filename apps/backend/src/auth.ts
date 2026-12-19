/**
 * Who someone is (Better Auth: password, email code, Google,
 * GitHub) and the device tokens we issue after
 * that. Accounts live in their own database (see `storage/`), whose tables Better Auth manages.
 */
import { log } from './log.js';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { emailOTP } from 'better-auth/plugins';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { usernameStore } from './usernames.js';
import type { Config } from './config.js';
import type { Storage } from './storage/index.js';
import type { Session } from './data/devices.js';

/** Sends a code. "admin" is a code for the admin page. */
export type Mailer = (
  email: string,
  code: string,
  purpose?: 'sign-in' | 'admin',
) => void | Promise<void>;

/** The two kinds of account that sign in with Better Auth; admins have their own (admins.ts). */
export type AccountKind = 'user' | 'dev';

/** No mail service yet: the sign-in code is printed in the server's window. */
export const consoleMailer: Mailer = (email, code) => {
  log(`\n  Sign-in code for ${email}: ${code}   (valid 10 minutes)\n`);
};

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export async function createAccounts(
  config: Config,
  mail: Mailer,
  storage: Storage,
  kind: AccountKind = 'user',
) {
  const scope = storage.scope(kind);
  const names = await usernameStore(scope);
  const model = (name: string): { modelName: string } => ({ modelName: `${scope.prefix}${name}` });
  const social = {
    ...(config.GOOGLE_CLIENT_ID !== undefined && config.GOOGLE_CLIENT_SECRET !== undefined
      ? {
          google: {
            clientId: config.GOOGLE_CLIENT_ID,
            clientSecret: config.GOOGLE_CLIENT_SECRET,
          },
        }
      : {}),
    ...(kind === 'user' &&
    config.LINKEDIN_CLIENT_ID !== undefined &&
    config.LINKEDIN_CLIENT_SECRET !== undefined
      ? {
          linkedin: {
            clientId: config.LINKEDIN_CLIENT_ID,
            clientSecret: config.LINKEDIN_CLIENT_SECRET,
          },
        }
      : {}),
    ...(kind === 'dev' &&
    config.GITHUB_CLIENT_ID !== undefined &&
    config.GITHUB_CLIENT_SECRET !== undefined
      ? {
          github: {
            clientId: config.GITHUB_CLIENT_ID,
            clientSecret: config.GITHUB_CLIENT_SECRET,
          },
        }
      : {}),
  };
  const options = {
    database: scope.auth,
    user: model('user'),
    session: model('session'),
    account: model('account'),
    verification: model('verification'),
    secret: config.secret,
    baseURL: config.publicUrl,
    // Each kind answers its providers on its own address.
    basePath: `/api/auth/${kind}`,
    telemetry: { enabled: false },
    // People and developers sign in on the same host; their library cookies must not meet.
    advanced: { cookiePrefix: `synqroy-${kind}` },
    logger: { level: 'error' as const, disabled: true },
    socialProviders: social,
    // No mail service yet, so a new address is not verified. The library compensates: such an
    // account is never joined to a Google one, and a later email code strips its password.
    emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 5,
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp }) => {
          await mail(email, otp);
        },
      }),
    ],
  };
  const { runMigrations } = await getMigrations(options);
  await runMigrations();
  const auth = betterAuth(options);

  return {
    auth,
    kind,
    socialProviders: Object.keys(social),
    sendCode: async (email: string): Promise<void> => {
      await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    },
    /** The user id for a correct code; undefined for a wrong, used or expired one. */
    async verifyCode(email: string, otp: string): Promise<string | undefined> {
      try {
        const result = await auth.api.signInEmailOTP({ body: { email, otp } });
        return result.user.id;
      } catch {
        return undefined;
      }
    },
    /** The new user's id; undefined when the address already has an account. */
    async register(name: string, email: string, password: string): Promise<string | undefined> {
      const context = await auth.$context;
      if ((await context.internalAdapter.findUserByEmail(email)) !== null) return undefined;
      return (await auth.api.signUpEmail({ body: { name, email, password } })).user.id;
    },
    /** The user id for the right password; undefined otherwise. */
    async checkPassword(email: string, password: string): Promise<string | undefined> {
      try {
        return (await auth.api.signInEmail({ body: { email, password } })).user.id;
      } catch {
        return undefined;
      }
    },
    /** Says nothing about whether the address has an account. */
    sendResetCode: async (email: string): Promise<void> => {
      await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    },
    async resetPassword(email: string, otp: string, password: string): Promise<boolean> {
      try {
        await auth.api.resetPasswordEmailOTP({ body: { email, otp, password } });
        return true;
      } catch {
        return false;
      }
    },
    async email(userId: string): Promise<string> {
      const context = await auth.$context;
      return (await context.internalAdapter.findUserById(userId))?.email ?? '';
    },
    async profile(userId: string): Promise<{ email: string; name: string; verified: boolean }> {
      const context = await auth.$context;
      const user = await context.internalAdapter.findUserById(userId);
      return {
        email: user?.email.toLowerCase() ?? '',
        name: user?.name ?? '',
        verified: user?.emailVerified === true,
      };
    },
    async rename(userId: string, name: string): Promise<void> {
      const context = await auth.$context;
      await context.internalAdapter.updateUser(userId, { name });
    },
    /** The name in this kind's addresses, given on first use and never changed. */
    async username(userId: string): Promise<string> {
      const context = await auth.$context;
      const user = await context.internalAdapter.findUserById(userId);
      return names.forUser(userId, user?.email ?? '');
    },
    userOfUsername: names.userOf,
    /** The newest accounts first, for an admin's list. */
    async list(
      limit: number,
    ): Promise<{ id: string; email: string; name: string; createdAt: number }[]> {
      const rows = await scope.db.all(
        `SELECT id, email, name, "createdAt" FROM "${scope.prefix}user" ORDER BY "createdAt" DESC LIMIT ?`,
        [limit],
      );
      return rows.map((r) => ({
        id: String(r.id),
        email: String(r.email),
        name: String(r.name),
        createdAt: new Date(r.createdAt as string | number | Date).getTime(),
      }));
    },
    async remove(userId: string): Promise<void> {
      const context = await auth.$context;
      await context.internalAdapter.deleteUserSessions(userId);
      await context.internalAdapter.deleteAccounts(userId);
      await context.internalAdapter.deleteUser(userId);
    },
  };
}

export type Accounts = Awaited<ReturnType<typeof createAccounts>>;

export const ACCESS_TTL_MS = 15 * 60_000;
export const REFRESH_TTL_MS = 60 * 24 * 3_600_000;

export const secretToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('base64url');
/** PKCE S256. */
export const challengeOf = hashToken;

const sign = (secret: string, data: string): string =>
  createHmac('sha256', secret).update(data).digest('base64url');

export function accessToken(secret: string, session: Session, now: number): string {
  const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: session.userId,
      dev: session.deviceId,
      exp: Math.floor((now + ACCESS_TTL_MS) / 1000),
    }),
  ).toString('base64url');
  return `${head}.${payload}.${sign(secret, `${head}.${payload}`)}`;
}

export function readAccessToken(secret: string, token: string, now: number): Session | undefined {
  const [head, payload, signature, extra] = token.split('.');
  if (head === undefined || payload === undefined || signature === undefined) return undefined;
  if (extra !== undefined) return undefined;
  const expected = Buffer.from(sign(secret, `${head}.${payload}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    sub: string;
    dev: string;
    exp: number;
  };
  if (claims.exp * 1000 <= now) return undefined;
  return { userId: claims.sub, deviceId: claims.dev };
}
