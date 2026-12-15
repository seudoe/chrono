/** The admin pages: plain forms, never linked from anywhere else on the site. */
import { html } from 'hono/html';
import { head, logo, themeToggle } from '../site/layout.js';

type Page = ReturnType<typeof html>;

const page = (title: string, content: unknown): Page =>
  html`<!doctype html>
    <html lang="en">
      ${head(`${title} · Kalends`)}
      <body>
        <div class="auth">
          <aside class="auth-side">
            ${logo}
            <p><strong>Administration.</strong> For people the server's owner has listed.</p>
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

const alert = (error?: string) =>
  error === undefined ? '' : html`<p class="error" role="alert">${error}</p>`;

/** The email box, and the same answer for every address once a code is asked for. */
export const adminLoginPage = (step: 'email' | 'code', email = '', error?: string): Page =>
  step === 'email'
    ? page(
        'Admin',
        html`${alert(error)}
          <form method="post" action="/admin/code">
            <label
              >Email
              <input type="email" name="email" autocomplete="username" required autofocus />
            </label>
            <button type="submit" class="primary">Send me a code</button>
          </form>`,
      )
    : page(
        'Enter the code',
        html`<p>If this address is allowed, a code was sent to it.</p>
          ${alert(error)}
          <form method="post" action="/admin/verify">
            <input type="hidden" name="email" value="${email}" />
            <label
              >Code
              <input
                name="otp"
                inputmode="numeric"
                pattern="[0-9]{6}"
                maxlength="6"
                autocomplete="one-time-code"
                required
                autofocus
              />
            </label>
            <button type="submit" class="primary">Sign in</button>
          </form>
          <p class="links"><a href="/admin">Use another address</a></p>`,
      );

export const adminHomePage = (email: string, endsAt: string): Page =>
  page(
    'Admin',
    html`<p>Signed in as <strong>${email}</strong>.</p>
      <p>This session ends at ${endsAt}, one hour after you signed in.</p>
      <form method="post" action="/admin/logout">
        <button type="submit" class="primary">Sign out</button>
      </form>`,
  );
