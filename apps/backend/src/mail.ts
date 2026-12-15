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

/**
 * With a mail service: sends the code. Without one, on a server for this computer: prints it in
 * the server's window. Without one on a public server: says so and sends nothing, so a code is
 * never shown to anyone but its owner.
 */
export function mailerFor(config: Config, transport?: Transport): Mailer {
  if (!hasMailService(config)) {
    if (config.localOnly) return consoleMailer;
    return () => {
      log(
        'No mail service is set (KALENDS_SMTP_HOST, _USER, _PASSWORD): a sign-in code was not sent.',
      );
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
      // The reply to the person never says whether a mail went, so this is the only trace.
      log('A sign-in mail could not be sent:', error instanceof Error ? error.message : error);
    }
  };
}
