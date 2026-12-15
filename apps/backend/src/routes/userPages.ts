/** The people's pages: landing, sign-in, and the signed-in dashboard, extensions and settings. */
import { html } from 'hono/html';
import type { Upcoming } from '../data/user.js';
import { dashboardPage, when, type NavLink } from '../site/dashboard.js';
import { sitePage, type Part } from '../site/layout.js';
import { authPage, MIN_PASSWORD } from './devPages.js';
import { notice } from './storePages.js';

const NAMES: Record<string, string> = { google: 'Google', linkedin: 'LinkedIn' };

export interface UserViewer {
  readonly email: string;
  readonly name: string;
  readonly username: string;
  readonly csrf: string;
}

const base = (v: UserViewer): string => `/user/${v.username}`;
const csrf = (v: UserViewer): Part => html`<input type="hidden" name="csrf" value="${v.csrf}" />`;

// ---- before signing in ------------------------------------------------------------------------

export const userLanding = (signedInAs: string | undefined): Part =>
  sitePage({
    title: 'Your calendar',
    description: 'Kalends is a calendar that keeps your plans in one place, on every device.',
    section: 'download',
    body: html`<section class="hero">
      <div class="wrap">
        <h1>Your calendar, wherever you are</h1>
        <p class="lede">
          Plan your days, keep your events and tasks together, and see the same calendar on your
          computer and in your browser.
        </p>
        <div class="actions">
          ${
            signedInAs === undefined
              ? html`<a class="btn primary" href="/user/login">Log in or register</a>`
              : html`<a class="btn primary" href="/user/${signedInAs}/calendar"
                  >Open your calendar</a
                >`
          }
          <a class="btn" href="/download">Get the app</a>
        </div>
        <ol class="steps">
          <li>Make an account, or sign in with Google or LinkedIn.</li>
          <li>Add events and tasks; they are saved on your device and kept in sync.</li>
          <li>Open the same calendar in the app or in your browser.</li>
        </ol>
      </div>
    </section>`,
  });

export type LoginView = 'login' | 'register' | 'code' | 'verify' | 'forgot' | 'reset';

const TITLES: Record<LoginView, string> = {
  login: 'Log in',
  register: 'Create your account',
  code: 'Log in with a code',
  verify: 'Enter your code',
  forgot: 'Forgot your password?',
  reset: 'Choose a new password',
};

const field = (name: string, label: string, extra = ''): Part =>
  html`<label
    >${label}
    <input name="${name}" ${extra} />
  </label>`;

export const userLoginPage = (
  view: LoginView,
  social: readonly string[],
  error?: string,
  values: { name?: string; email?: string; next?: string | undefined } = {},
  done?: string,
): Part => {
  const email = values.email ?? '';
  const next =
    values.next === undefined
      ? html``
      : html`<input type="hidden" name="next" value="${values.next}" />`;
  const keep = values.next === undefined ? '' : `&next=${encodeURIComponent(values.next)}`;
  const tabs = view === 'login' || view === 'register';
  const form =
    view === 'login'
      ? html`<form method="post" action="/user/login">
            ${next}
            ${field('email', 'Email', `type="email" value="${email}" autocomplete="username" required`)}
            ${field('password', 'Password', 'type="password" autocomplete="current-password" maxlength="128" required')}
            <button type="submit" class="primary">Log in</button>
          </form>
          <p class="links">
            <a href="/user/login?view=code">Email me a code instead</a> ·
            <a href="/user/login?view=forgot">Forgot your password?</a>
          </p>`
      : view === 'register'
        ? html`<form method="post" action="/user/register">
            ${next}
            ${field('name', 'Name', `value="${values.name ?? ''}" autocomplete="name" maxlength="80" required`)}
            ${field('email', 'Email', `type="email" value="${email}" autocomplete="username" required`)}
            ${field('password', `Password (at least ${String(MIN_PASSWORD)} characters)`, `type="password" autocomplete="new-password" minlength="${String(MIN_PASSWORD)}" maxlength="128" required`)}
            <button type="submit" class="primary">Create account</button>
          </form>`
        : view === 'code'
          ? html`<form method="post" action="/user/code">
                ${next}
                ${field('email', 'Email', `type="email" value="${email}" autocomplete="username" required`)}
                <button type="submit" class="primary">Email me a code</button>
              </form>
              <p class="links"><a href="/user/login">Use a password instead</a></p>`
          : view === 'verify'
            ? html`<p class="meta">If ${email} has an account, a code is on its way.</p>
                <form method="post" action="/user/verify">
                  <input type="hidden" name="email" value="${email}" />
                  ${next}
                  ${field('otp', 'Code', 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" required')}
                  <button type="submit" class="primary">Log in</button>
                </form>`
            : view === 'forgot'
              ? html`<form method="post" action="/user/forgot">
                    ${field('email', 'Email', `type="email" value="${email}" autocomplete="username" required`)}
                    <button type="submit" class="primary">Email me a code</button>
                  </form>
                  <p class="links"><a href="/user/login">Back to log in</a></p>`
              : html`<p class="meta">If ${email} has an account, a code is on its way.</p>
                  <form method="post" action="/user/reset">
                    <input type="hidden" name="email" value="${email}" />
                    ${field('otp', 'Code', 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" required')}
                    ${field('password', `New password (at least ${String(MIN_PASSWORD)} characters)`, `type="password" autocomplete="new-password" minlength="${String(MIN_PASSWORD)}" maxlength="128" required`)}
                    <button type="submit" class="primary">Change password</button>
                  </form>`;
  return authPage(
    TITLES[view],
    html`${
        tabs
          ? html`<nav class="tabbar" aria-label="Log in or register">
              <a
                href="/user/login${keep === '' ? '' : `?${keep.slice(1)}`}"
                ${view === 'login' ? 'aria-current="page"' : ''}
                >Log in</a
              >
              <a
                href="/user/login?view=register${keep}"
                ${view === 'register' ? 'aria-current="page"' : ''}
                >Register</a
              >
            </nav>`
          : ''
      }
      ${notice(error)} ${done === undefined ? '' : html`<p class="note">${done}</p>`}
      ${
        tabs
          ? html`${social.map(
              (p) =>
                html`<a class="btn wide" href="/user/social/${p}"
                  >Continue with ${NAMES[p] ?? p}</a
                >`,
            )}
            ${social.length === 0 ? '' : html`<p class="meta">or with your email</p>`}`
          : ''
      }
      ${form}
      <p class="links"><a href="/user">About Kalends</a></p>`,
    html`<strong>Your calendar, on every device.</strong> Log in to open it in your browser.`,
  );
};

// ---- signed in ---------------------------------------------------------------------------------

const nav = (v: UserViewer): NavLink[] => [
  { href: base(v), label: 'Home' },
  { href: `${base(v)}/calendar`, label: 'Calendar' },
  { href: `${base(v)}/extensions`, label: 'Extensions' },
  { href: `${base(v)}/account-settings`, label: 'Account settings' },
  { href: '/download', label: 'Get the app' },
];

const shell = (v: UserViewer, title: string, current: string, body: unknown): Part =>
  dashboardPage({
    title,
    who: v.email,
    nav: nav(v),
    current,
    signOut: { action: '/user/logout', csrf: v.csrf },
    body,
  });

export interface DeviceRow {
  readonly id: string;
  readonly name: string;
  readonly platform: string;
  readonly createdAt: number;
  readonly lastSeenAt: number;
}

export interface InstalledRow {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly enabled: boolean;
}

/** How an event's start reads in its own time zone, for example "Mon 5 Jun, 09:30". */
export function startText(e: Upcoming): string {
  const zone = (() => {
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: e.zone }).resolvedOptions().timeZone;
    } catch {
      return 'UTC';
    }
  })();
  const day = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: zone,
  }).format(e.startMs);
  if (e.allDay) return `${day}, all day`;
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone,
  }).format(e.startMs);
  return `${day}, ${time}`;
}

export interface HomeFacts {
  readonly upcoming: readonly Upcoming[];
  /** Hours of timed events in the next seven days. */
  readonly bookedHours: number;
  readonly extensions: readonly InstalledRow[];
  readonly devices: readonly DeviceRow[];
}

const hoursText = (h: number): string => (Number.isInteger(h) ? String(h) : h.toFixed(1));

export const homeBody = (v: UserViewer, facts: HomeFacts): Part => {
  const next = facts.upcoming[0];
  const link = (id: string): string => `${base(v)}/calendar?event=${encodeURIComponent(id)}`;
  return shell(
    v,
    `Hello, ${v.name}`,
    base(v),
    html`<p><a class="btn primary" href="${base(v)}/calendar">Open your calendar</a></p>
      <div class="cards-row">
        <div class="stat">
          <strong>${facts.upcoming.length}</strong>coming up in the next 7 days
        </div>
        <div class="stat">
          <strong>${hoursText(facts.bookedHours)}</strong>hours booked this week
        </div>
        <div class="stat"><strong>${facts.extensions.length}</strong>extensions installed</div>
        <div class="stat"><strong>${facts.devices.length}</strong>devices signed in</div>
      </div>

      <h2>Next up</h2>
      ${
        next === undefined
          ? html`<p class="empty">Nothing is planned for the next seven days.</p>`
          : html`<article class="entry">
              <h3><a href="${link(next.id)}">${next.title}</a></h3>
              <div class="meta">${startText(next)}</div>
            </article>`
      }
      ${
        facts.upcoming.length > 1
          ? html`<h2>The rest of the week</h2>
              <ul class="plain">
                ${facts.upcoming.slice(1).map(
                  (e) =>
                    html`<li>
                      <a href="${link(e.id)}">${e.title}</a>
                      <span class="meta">${startText(e)}</span>
                    </li>`,
                )}
              </ul>`
          : ''
      }

      <h2>Your devices</h2>
      ${
        facts.devices.length === 0
          ? html`<p class="empty">
              No device is signed in yet. <a href="/download">Get the app</a>.
            </p>`
          : html`<ul class="plain">
              ${facts.devices.map(
                (d) =>
                  html`<li>
                    ${d.name} <span class="meta">last synced ${when(d.lastSeenAt)}</span>
                  </li>`,
              )}
            </ul>`
      }
      <p class="meta">
        The calendar keeps working without a connection; signing in keeps your devices in step.
        Repeating events are not listed here; they show in the calendar.
      </p>`,
  );
};

export const extensionsPage = (v: UserViewer, rows: readonly InstalledRow[]): Part =>
  shell(
    v,
    'Extensions',
    `${base(v)}/extensions`,
    html`<p>
        Extensions add things to the calendar, such as new views or commands. You choose them in the
        app; this is what is installed on your devices.
      </p>
      ${
        rows.length === 0
          ? html`<p class="empty">Nothing installed yet.</p>`
          : html`<div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Version</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(
                    (r) =>
                      html`<tr>
                        <td>
                          ${r.name}
                          <div class="meta">${r.id}</div>
                        </td>
                        <td>${r.version}</td>
                        <td>${r.enabled ? 'On' : 'Off'}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
      }
      <p><a class="btn" href="/store">Browse the store</a></p>`,
  );

export const settingsPage = (
  v: UserViewer,
  devices: readonly DeviceRow[],
  message: { error?: string; done?: string } = {},
): Part =>
  shell(
    v,
    'Account settings',
    `${base(v)}/account-settings`,
    html`${notice(message.error)}
      ${message.done === undefined ? '' : html`<p class="note">${message.done}</p>`}
      <h2>Profile</h2>
      <form class="row" method="post" action="${base(v)}/account-settings/name">
        ${csrf(v)}
        <input name="name" value="${v.name}" maxlength="80" required aria-label="Name" />
        <button>Save name</button>
      </form>
      <p class="meta">Your email is ${v.email}. Your page address is /user/${v.username}.</p>

      <h2>Password</h2>
      <p>
        We change passwords with an emailed code.
        <a href="/user/login?view=forgot">Send me a code</a>
      </p>

      <h2>Your devices</h2>
      ${
        devices.length === 0
          ? html`<p class="empty">No device is signed in.</p>`
          : html`<div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Signed in</th>
                    <th>Last seen</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${devices.map(
                    (d) =>
                      html`<tr>
                        <td>
                          ${d.name}
                          <div class="meta">${d.platform}</div>
                        </td>
                        <td>${when(d.createdAt)}</td>
                        <td>${when(d.lastSeenAt)}</td>
                        <td>
                          <form method="post" action="${base(v)}/account-settings/device">
                            ${csrf(v)}<input type="hidden" name="id" value="${d.id}" />
                            <button>Sign out</button>
                            <button name="wipe" value="1">Sign out and erase</button>
                          </form>
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
      }

      <h2>Your data</h2>
      <p><a class="btn" href="${base(v)}/account-settings/export">Download everything</a></p>

      <h2>Sign out everywhere</h2>
      <form method="post" action="${base(v)}/account-settings/sign-out-everywhere">
        ${csrf(v)}<button>Sign out of the website on every browser</button>
      </form>

      <h2>Delete your account</h2>
      <p>
        This removes your calendar from the server and signs out your devices. It cannot be undone.
      </p>
      <form class="row" method="post" action="${base(v)}/account-settings/delete">
        ${csrf(v)}
        <input
          name="confirm"
          placeholder="Type your email"
          aria-label="Type your email to confirm"
          required
        />
        <button class="danger">Delete my account</button>
      </form>`,
  );

export const userNotFound = (v: UserViewer): Part =>
  shell(v, 'Not found', '', html`<p class="empty">There is nothing at this address.</p>`);
