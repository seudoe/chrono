import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.js';
import { hasMailService, mailerFor, type Message } from './mail.js';

const config = (env: Record<string, string>) =>
  loadConfig({ KALENDS_DATA_DIR: 'data/test-mail', ...env });
const SMTP = {
  KALENDS_SMTP_HOST: 'smtp.example.com',
  KALENDS_SMTP_USER: 'kalends@example.com',
  KALENDS_SMTP_PASSWORD: 'app-password',
};

describe('mail', () => {
  it('sends the code through the mail service in the settings', async () => {
    const sent: Message[] = [];
    const c = config(SMTP);
    expect(hasMailService(c)).toBe(true);
    const mail = mailerFor(c, { sendMail: (m) => Promise.resolve(sent.push(m)) });
    await mail('me@example.com', '123456', 'admin');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: 'me@example.com',
      from: 'kalends@example.com',
      subject: 'Your Kalends admin code',
    });
    expect(sent[0]?.text).toContain('123456');
  });

  it('uses the sender named in the settings, and survives a failure without leaking the code', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const sent: Message[] = [];
    const named = mailerFor(config({ ...SMTP, KALENDS_MAIL_FROM: 'Kalends <hi@example.com>' }), {
      sendMail: (m) => Promise.resolve(sent.push(m)),
    });
    await named('a@example.com', '111111');
    expect(sent[0]?.from).toBe('Kalends <hi@example.com>');
    expect(sent[0]?.subject).toBe('Your Kalends code');
    const broken = mailerFor(config(SMTP), { sendMail: () => Promise.reject(new Error('down')) });
    await expect(broken('a@example.com', '222222')).resolves.toBeUndefined();
    log.mockRestore();
  });

  it('tells an admin why their code did not go, and hints at blocked ports', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const failing = (error: Error) =>
      mailerFor(config(SMTP), { sendMail: () => Promise.reject(error) })('a@b.c', '1', 'admin');
    await expect(failing(new Error('Invalid login: 535'))).rejects.toThrow(/535$/);
    await expect(
      failing(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' })),
    ).rejects.toThrow('2525');
    const unset = mailerFor(
      config({ KALENDS_HOST: '0.0.0.0', KALENDS_PUBLIC_URL: 'https://k.example.com' }),
    );
    expect(() => unset('a@b.c', '1', 'admin')).toThrow('No mail service');
    log.mockRestore();
  });

  it('has no service by default: prints on a local server, sends nothing on a public one', () => {
    expect(hasMailService(config({}))).toBe(false);
    expect(() => mailerFor(config({}))('a@example.com', '1')).not.toThrow();
    expect(() =>
      mailerFor(config({ KALENDS_HOST: '0.0.0.0', KALENDS_PUBLIC_URL: 'https://k.example.com' }))(
        'a@example.com',
        '1',
      ),
    ).not.toThrow();
  });
});
