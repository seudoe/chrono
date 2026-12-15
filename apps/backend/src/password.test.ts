import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../test/harness.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => {
  await s.stop();
});

/** Opens the sign-in page and returns the flow its forms carry. */
async function open(): Promise<string> {
  const query = new URLSearchParams({
    code_challenge: 'a'.repeat(43),
    state: 'state-123456',
    redirect_uri: 'http://127.0.0.1:5555/callback',
    device_name: 'Laptop',
    platform: 'win32',
  });
  const page = await (await s.request(`/v1/desktop/authorize?${query.toString()}`)).text();
  return /name="flow" value="([^"]+)"/.exec(page)?.[1] ?? '';
}

const submit = async (path: string, fields: Record<string, string>) =>
  s.form(`/v1/desktop/${path}`, { flow: await open(), ...fields });

const person = { name: 'Asha', email: 'asha@example.com', password: 'correct horse' };

describe('accounts with a password', () => {
  it('registers, then signs in with the same password', async () => {
    const created = await submit('register', person);
    expect(created.status).toBe(303);
    expect(created.headers.get('location')).toContain('code=');

    const back = await submit('password', { ...person, email: ' Asha@Example.com ' });
    expect(back.status).toBe(303);
  });

  it('refuses a second account, a wrong password and weak input', async () => {
    const twice = await submit('register', { ...person, password: 'another one' });
    expect(twice.status).toBe(400);
    expect(await twice.text()).toContain('already has an account');
    const wrong = await submit('password', { ...person, password: 'another one' });
    expect(wrong.status).toBe(401);

    for (const bad of [{ name: ' ' }, { email: 'nope' }, { password: 'short' }]) {
      const fields = { ...person, email: 'new@example.com', ...bad };
      expect((await submit('register', fields)).status).toBe(400);
    }
  });

  it('shows a name typed as markup as text', async () => {
    const page = await submit('register', { ...person, name: '"><script>x</script>' });
    expect(await page.text()).not.toContain('<script>');
  });

  it('resets a forgotten password with a code', async () => {
    await submit('forgot', { email: person.email });
    const otp = s.codes.get(person.email) ?? '';
    const fields = { email: person.email, password: 'a new password' };
    expect((await submit('reset', { ...fields, otp: '000000x' })).status).toBe(400);
    expect((await submit('reset', { ...fields, otp })).status).toBe(303);
    expect((await submit('password', person)).status).toBe(401);
    expect((await submit('password', fields)).status).toBe(303);
  });

  it('serves each page, and only for a live sign-in', async () => {
    const flow = await open();
    for (const path of ['signin', 'register', 'code', 'forgot']) {
      expect((await s.request(`/v1/desktop/${path}?flow=${flow}`)).status).toBe(200);
      expect((await s.request(`/v1/desktop/${path}?flow=gone`)).status).toBe(400);
    }
  });

  it('stops someone guessing at one account', async () => {
    const fields = { email: 'guessed@example.com', password: 'wrong guess' };
    for (let i = 0; i < 10; i++) await submit('password', fields);
    expect((await submit('password', fields)).status).toBe(429);
  });
});
