/** Sends the sign-in codes: through the mail service in the settings, else as the server can. */
import nodemailer from 'nodemailer';
import type { Config } from './config.js';
import { consoleMailer, type Mailer } from './auth.js';
import { log } from './log.js';

export interface Message {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}
export interface Transport {
  sendMail(message: Message): Promise<unknown>;
}

const SUBJECTS = {
  'sign-in': 'Your Kalends code',
  admin: 'Your Kalends admin code',
} as const;

/** Whether the settings name a mail service. */
export const hasMailService = (config: Config): boolean =>
  config.KALENDS_SMTP_HOST !== undefined &&
  config.KALENDS_SMTP_USER !== undefined &&
  config.KALENDS_SMTP_PASSWORD !== undefined;

/** Why an admin's code was not sent, in words fit to show on the page. */
export class MailError extends Error {
  override readonly name = 'MailError';
}

const BLOCKED =
  ' This host may block mail ports: Render’s free plan blocks 465 and 587. A mail provider on port 2525 gets through.';

function reason(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message : String(error);
  const unreachable = ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET'].includes(String(code));
  return unreachable || /timeout/i.test(message) ? `${message}.${BLOCKED}` : message;
}

/**
 * With a mail service: sends the code. Without one, on a server for this computer: prints it in
 * the server's window. Without one on a public server: says so and sends nothing, so a code is
 * never shown to anyone but its owner.
 */
export function mailerFor(config: Config, transport?: Transport): Mailer {
  if (!hasMailService(config)) {
    if (config.localOnly) return consoleMailer;
    return (_email, _code, purpose) => {
      const missing = 'No mail service is set (KALENDS_SMTP_HOST, _USER, _PASSWORD)';
      log(`${missing}: a sign-in code was not sent.`);
      if (purpose === 'admin') throw new MailError(`${missing}.`);
    };
  }
  const port = config.KALENDS_SMTP_PORT;
  const sender: Transport =
    transport ??
    nodemailer.createTransport({
      host: config.KALENDS_SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: config.KALENDS_SMTP_USER, pass: config.KALENDS_SMTP_PASSWORD },
      // The library waits two minutes by default, with the person staring at a loading page.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  const from = config.KALENDS_MAIL_FROM ?? config.KALENDS_SMTP_USER ?? '';
  return async (email, code, purpose = 'sign-in') => {
    try {
      await sender.sendMail({
        from,
        to: email,
        subject: SUBJECTS[purpose],
        text: `Your code is ${code}. It works for 10 minutes.\n\nIf you did not ask for it, ignore this message.`,
      });
    } catch (error) {
      log('A sign-in mail could not be sent:', error instanceof Error ? error.message : error);
      // People and developers get the same reply either way; an admin is told why.
      if (purpose === 'admin') throw new MailError(reason(error));
    }
  };
}
