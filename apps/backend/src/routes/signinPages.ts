/** The sign-in pages the system browser shows. Plain forms: they run no script. */
import { html } from 'hono/html';
import { head, logo, themeToggle } from '../site/layout.js';

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

type Page = ReturnType<typeof html>;

const NAMES: Record<string, string> = {
  google: 'Google',
  github: 'GitHub',
  linkedin: 'LinkedIn',
};

const page = (title: string, content: unknown) =>
  html`<!doctype html>
    <html lang="en">
      ${head(`${title} · Kalends`)}
      <body>
        <div class="auth">
          <aside class="auth-side">
            ${logo}
            <p>
              <strong>Your calendar, on every device you sign in to.</strong>
              It keeps working offline, and catches up when you are back.
            </p>
          </aside>
          <main class="auth-main">
            ${themeToggle}
            <div class="auth-box">
              <h1>${title}</h1>
              ${content}
            </div>
          </main>
        </div>
      </body>
    </html>`;

export interface Visit {
  readonly flowId: string;
  /** What is being signed in. */
  readonly device: string;
  readonly social: readonly string[];
}

const alert = (error: string | undefined) =>
  error === undefined ? '' : html`<p class="error" role="alert">${error}</p>`;

const intro = (visit: Visit) => html`<p>This signs in <strong>${visit.device}</strong>.</p>`;

const providers = (visit: Visit) =>
  html`${visit.social.map(
    (p) =>
      html`<a class="btn provider" href="/v1/desktop/social/${p}?flow=${visit.flowId}"
        >Continue with ${NAMES[p] ?? p}</a
      >`,
  )}
  ${visit.social.length > 0 ? html`<p class="or">or</p>` : ''}`;

const link = (visit: Visit, path: string, text: string) =>
  html`<a href="/v1/desktop/${path}?flow=${visit.flowId}">${text}</a>`;

const hidden = (visit: Visit) => html`<input type="hidden" name="flow" value="${visit.flowId}" />`;

const emailInput = (value = '') =>
  html`<label
    >Email
    <input type="email" name="email" value="${value}" autocomplete="username" required />
  </label>`;

const newPassword = (label: string) =>
  html`<label
    >${label}
    <input
      type="password"
      name="password"
      autocomplete="new-password"
      minlength="${MIN_PASSWORD}"
      maxlength="${MAX_PASSWORD}"
      required
    />
  </label>`;

const codeInput = html`<label
  >Code
  <input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autofocus />
</label>`;

const printed = (email: string) =>
  html`<p>A 6-digit code was sent to <strong>${email}</strong>.</p>
    <p>This is a local server, so the code is printed in the window that runs it.</p>`;

export const passwordPage = (visit: Visit, error?: string, email?: string): Page =>
  page(
    'Sign in',
    html`${intro(visit)}${alert(error)}${providers(visit)}
      <form method="post" action="/v1/desktop/password">
        ${hidden(visit)}${emailInput(email)}
        <label
          >Password
          <input
            type="password"
            name="password"
            autocomplete="current-password"
            maxlength="${MAX_PASSWORD}"
            required
          />
        </label>
        <button type="submit" class="primary">Sign in</button>
      </form>
      <p class="links">
        ${link(visit, 'register', 'Create an account')}
        ${link(visit, 'forgot', 'Forgot your password?')}
        ${link(visit, 'code', 'Use an email code instead')}
      </p>`,
  );

export const registerPage = (visit: Visit, error?: string, name = '', email = ''): Page =>
  page(
    'Create an account',
    html`${intro(visit)}${alert(error)}${providers(visit)}
      <form method="post" action="/v1/desktop/register">
        ${hidden(visit)}
        <label
          >Name
          <input
            name="name"
            value="${name}"
            autocomplete="name"
            maxlength="80"
            required
            autofocus
          />
        </label>
        ${emailInput(email)}${newPassword(`Password (at least ${String(MIN_PASSWORD)} characters)`)}
        <button type="submit" class="primary">Create account</button>
      </form>
      <p class="links">${link(visit, 'signin', 'I already have an account')}</p>`,
  );

export const emailPage = (visit: Visit, error?: string): Page =>
  page(
    'Email me a code',
    html`${intro(visit)}${alert(error)}
      <form method="post" action="/v1/desktop/email">
        ${hidden(visit)}${emailInput()}
        <button type="submit" class="primary">Send me a code</button>
      </form>
      <p class="links">${link(visit, 'signin', 'Use a password instead')}</p>`,
  );

export const codePage = (visit: Visit, email: string, error?: string): Page =>
  page(
    'Enter the code',
    html`${printed(email)}${alert(error)}
      <form method="post" action="/v1/desktop/verify">
        ${hidden(visit)}
        <input type="hidden" name="email" value="${email}" />
        ${codeInput}
        <button type="submit" class="primary">Sign in</button>
      </form>
      <p class="hint">
        The first time you use a code, a password set before it stops working. You can set a new one
        with “Forgot your password?”.
      </p>`,
  );

export const forgotPage = (visit: Visit, error?: string): Page =>
  page(
    'Reset your password',
    html`${alert(error)}
      <form method="post" action="/v1/desktop/forgot">
        ${hidden(visit)}${emailInput()}
        <button type="submit" class="primary">Send me a code</button>
      </form>
      <p class="links">${link(visit, 'signin', 'Back to sign in')}</p>`,
  );

export const resetPage = (visit: Visit, email: string, error?: string): Page =>
  page(
    'Choose a new password',
    html`${printed(email)}${alert(error)}
      <form method="post" action="/v1/desktop/reset">
        ${hidden(visit)}
        <input type="hidden" name="email" value="${email}" />
        ${codeInput}${newPassword('New password')}
        <button type="submit" class="primary">Save and sign in</button>
      </form>
      <p class="links">${link(visit, 'forgot', 'Send a new code')}</p>`,
  );
