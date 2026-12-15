/**
 * Who someone is (Better Auth: password, email code, Google,
 * GitHub) and the device tokens we issue after
 * that. Accounts live in their own SQLite file, which Better Auth manages.
 */
import { log } from './log.js';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { emailOTP } from 'better-auth/plugins';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { usernameStore } from './usernames.js';
import type { Config } from './config.js';
import type { Session } from './data/devices.js';

/**
 * The only admin, for testing (decision N118). Made when the server starts, and only on a server
 * that stays on this computer, because the password is no secret.
 */
export const ADMIN = { name: 'Admin', email: 'admin@gmail.com', password: 'password' } as const;

/** The admin signs in with the password and no other way. */
const isAdminEmail = (email: string): boolean => email.trim().toLowerCase() === ADMIN.email;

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
export async function createAccounts(config: Config, mail: Mailer, kind: AccountKind = 'user') {
  const database = new DatabaseSync(join(config.dataDir, `auth-${kind}.db`));
  const names = usernameStore(database);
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
    database,
    secret: config.secret,
    baseURL: config.publicUrl,
    // Each kind answers its providers on its own address.
    basePath: `/api/auth/${kind}`,
    telemetry: { enabled: false },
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

  if (kind === 'user' && config.localOnly) {
    const context = await auth.$context;
    const found = await context.internalAdapter.findUserByEmail(ADMIN.email, {
      includeAccounts: true,
    });
    const id = found?.user.id ?? (await auth.api.signUpEmail({ body: ADMIN })).user.id;
    await context.internalAdapter.updateUser(id, { emailVerified: true });
    // Put back on every start, also over an account someone registered with this address earlier.
    const hash = await context.password.hash(ADMIN.password);
    if (found === null || found.accounts.some((a) => a.providerId === 'credential')) {
      await context.internalAdapter.updatePassword(id, hash);
    } else {
      await context.internalAdapter.linkAccount({
        userId: id,
        providerId: 'credential',
        accountId: id,
        password: hash,
      });
    }
  }

  return {
    auth,
    kind,
    socialProviders: Object.keys(social),
    sendCode: async (email: string): Promise<void> => {
      if (isAdminEmail(email)) return;
      await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    },
    /** The user id for a correct code; undefined for a wrong, used or expired one. */
    async verifyCode(email: string, otp: string): Promise<string | undefined> {
      if (isAdminEmail(email)) return undefined;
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
      if (isAdminEmail(email)) return;
      await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    },
    async resetPassword(email: string, otp: string, password: string): Promise<boolean> {
      if (isAdminEmail(email)) return false;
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
    /** The name in this kind's addresses, given on first use and never changed. */
    async username(userId: string): Promise<string> {
      const context = await auth.$context;
      const user = await context.internalAdapter.findUserById(userId);
      return names.forUser(userId, user?.email ?? '');
    },
    userOfUsername: names.userOf,
    async remove(userId: string): Promise<void> {
      const context = await auth.$context;
      await context.internalAdapter.deleteUserSessions(userId);
      await context.internalAdapter.deleteAccounts(userId);
      await context.internalAdapter.deleteUser(userId);
    },
    close(): void {
      database.close();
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
