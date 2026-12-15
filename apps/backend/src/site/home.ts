/** The people's landing page, at /user. Every claim here is something the app does today. */
import { html } from 'hono/html';
import { PRODUCT, sitePage, type Part } from './layout.js';

const shot = (name: string, alt: string): Part =>
  html`<div class="shot">
    <img
      class="on-dark"
      src="/site/shots/${name}-dark.png"
      alt="${alt}"
      width="1440"
      height="900"
    />
    <img
      class="on-light"
      src="/site/shots/${name}-light.png"
      alt="${alt}"
      width="1440"
      height="900"
    />
  </div>`;

const KINDS: readonly [string, string, string][] = [
  ['', 'Events', 'Meetings, classes, trips. Timed, all day or across several days.'],
  ['c4', 'Deadlines', 'The moment something is due, counted down to instead of blocked out.'],
  ['c3', 'Tasks', 'Work with a status: planned, in progress, done or missed.'],
  ['c5', 'Trackers', 'Things you follow over a stretch of time.'],
  ['c2', 'Logs', 'What actually happened, kept beside what you planned.'],
  ['c6', 'Reminders', 'A nudge at the right time, with alerts you set.'],
];

export const homePage = (signedInAs: string | undefined): Part =>
  sitePage({
    account:
      signedInAs === undefined
        ? undefined
        : { href: `/user/${signedInAs}`, label: 'Your dashboard' },
    title: `${PRODUCT}: a calendar you can build on`,
    description:
      'Events, tasks and deadlines in one calendar that keeps your data on your computer and grows with extensions.',
    body: html`<section class="hero">
        <div class="wrap">
          <p class="eyebrow">The first day of every month</p>
          <h1>One calendar for everything with a date on it.</h1>
          <div class="hero-row">
            <p class="lede">
              ${PRODUCT} keeps your events, tasks and deadlines on your own computer, and extensions
              bring in the rest: coding contests, GitHub reviews, public holidays.
            </p>
            <div>
              <div class="actions">
                <a class="btn primary" href="/download">Download ${PRODUCT}</a>
                ${signedInAs === undefined ? html`<a class="btn" href="/user/login">Log in or register</a>` : html`<a class="btn" href="/user/${signedInAs}/calendar">Open your calendar</a>`}
              </div>
              <p class="note">
                The desktop app works without an account. For Windows, macOS and Linux.
              </p>
            </div>
          </div>
        </div>
      </section>
      <section class="wrap" aria-label="The app">
        ${shot('week', `A week in ${PRODUCT}, with folders in the side bar`)}
      </section>

      <section class="band first">
        <div class="wrap">
          <div class="head">
            <h2>Not everything is an hour-long block.</h2>
            <p>
              A due date, a habit and a meeting behave differently. ${PRODUCT} knows which is which,
              so overdue work stays in front of you and finished work steps back.
            </p>
          </div>
          <div class="ruled">
            ${KINDS.map(
              ([color, name, text]) =>
                html`<div>
                  <h3><span class="swatch ${color}"></span>${name}</h3>
                  <p>${text}</p>
                </div>`,
            )}
          </div>
        </div>
      </section>

      <section class="band">
        <div class="wrap split">
          <div>
            <h2>Extensions, the way your editor does them.</h2>
            <p class="muted">
              An extension says what it needs before you install it. It reaches only the sites it
              listed, and you can turn it off at any time.
            </p>
            <ul class="list">
              <li><span>Codeforces contests</span><span>Upcoming rounds, with reminders</span></li>
              <li><span>GitHub</span><span>Issues, pull requests and reviews as tasks</span></li>
              <li><span>Indian holidays</span><span>Public holidays and festivals</span></li>
            </ul>
            <div class="actions">
              <a class="btn" href="/extensions">Browse extensions</a>
            </div>
          </div>
          <div class="callout">
            <p class="eyebrow">Before you install</p>
            <h3>Add only what you need.</h3>
            <p class="muted">
              Each extension lists what it may do before you install it, and its reviews are public.
              Remove one and what it added goes with it.
            </p>
          </div>
        </div>
      </section>

      <section class="band">
        <div class="wrap">
          <div class="head">
            <h2>Less typing, without giving up control.</h2>
            <p>Both need you to sign in, because the model runs behind your ${PRODUCT} server.</p>
          </div>
          <div class="ruled two">
            <div>
              <h3>Ask the assistant</h3>
              <p>
                Ask what your week looks like, or ask it to move things. It shows the changes first:
                you apply them, and you can undo them. Folders you hide are never sent.
              </p>
            </div>
            <div>
              <h3>Capture from the screen</h3>
              <p>
                On desktop, press a shortcut over a poster, a mail or a chat and turn what you see
                into a dated item. The clipboard, files and pasted text work too.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section class="band">
        <div class="wrap">
          <div class="head">
            <h2>Your calendar stays yours.</h2>
            <p>
              The data lives on your device and works with no connection. Sign in only if you want
              it on your other devices.
            </p>
          </div>
          ${shot('month', `A month in ${PRODUCT}`)}
          <div class="ruled">
            <div>
              <h3>Folders and colours</h3>
              <p>Arrange your calendar like files, and hide or show any folder with a checkbox.</p>
            </div>
            <div>
              <h3>Keyboard first</h3>
              <p><kbd>Ctrl</kbd> <kbd>K</kbd> finds anything and runs any command.</p>
            </div>
            <div>
              <h3>Take it with you</h3>
              <p>Export everything as a ${PRODUCT} file, or as iCalendar for other apps.</p>
            </div>
          </div>
        </div>
      </section>

      <section class="band close">
        <div class="wrap">
          <h2>Start with this week.</h2>
          <div class="actions">
            <a class="btn primary" href="/download">Download ${PRODUCT}</a>
            ${signedInAs === undefined ? html`<a class="btn" href="/user/login">Log in or register</a>` : html`<a class="btn" href="/user/${signedInAs}/calendar">Open your calendar</a>`}
          </div>
        </div>
      </section>`,
  });
