/** The terms of service and the privacy policy. Keep them true to what the server does. */
import { html } from 'hono/html';
import { PRODUCT, sitePage, type Part } from './layout.js';

const UPDATED = '16 December 2026';

const legalPage = (title: string, description: string, body: Part): Part =>
  sitePage({
    title: `${title} · ${PRODUCT}`,
    description,
    body: html`<div class="wrap legal prose">
      <h1>${title}</h1>
      <p class="meta">Last updated ${UPDATED}</p>
      ${body}
    </div>`,
  });

export const termsPage = (): Part =>
  legalPage(
    'Terms of service',
    `The terms for using ${PRODUCT}.`,
    html`<p>
        These terms apply to the ${PRODUCT} website, apps, sync service and extensions catalogue. By
        using them or creating an account, you agree to these terms. If you do not agree, please do
        not use ${PRODUCT}.
      </p>
      <h2>An early version</h2>
      <p>
        ${PRODUCT} is a prototype under active development. Features can change or stop working, the
        service can be offline, and data can be lost. Keep your own copy of anything important, and
        do not rely on ${PRODUCT} as your only reminder for medical, legal, financial or
        safety-critical events.
      </p>
      <h2>Your account</h2>
      <ul>
        <li>Give accurate details and keep your password and devices secure.</li>
        <li>You are responsible for what is done through your account.</li>
        <li>You must be at least 13, or older if the law where you live requires it.</li>
        <li>You can delete your account at any time from your account settings.</li>
      </ul>
      <h2>Your content</h2>
      <p>
        Your events, tasks, files and other content stay yours. You allow us to store, copy and
        process them only as needed to run ${PRODUCT} for you, such as syncing them between your
        devices or answering a request you make to the assistant.
      </p>
      <h2>Acceptable use</h2>
      <p>Do not use ${PRODUCT} to:</p>
      <ul>
        <li>break the law or violate other people's rights;</li>
        <li>upload malware, or extensions that collect data or act without people's knowledge;</li>
        <li>harass others, post spam or write fake reviews;</li>
        <li>access other people's accounts or data;</li>
        <li>overload the service or get around its limits or security.</li>
      </ul>
      <h2>Assistant</h2>
      <p>
        The assistant and capture features use AI models and can be wrong. Check dates, times and
        other details before you rely on them.
      </p>
      <h2>Extensions</h2>
      <p>
        Extensions are made by their publishers. We review submissions, but a review is not a
        guarantee that an extension is safe or correct. Read the permissions an extension asks for
        before you install it. An extension may connect to other services, which have their own
        terms.
      </p>
      <h2>Developers</h2>
      <p>
        If you publish an extension, you confirm that you have the right to distribute it, that its
        description is accurate and that it follows these terms. You keep ownership of your work and
        allow us to host and distribute it through the catalogue. We can refuse or remove an
        extension, and suspend or ban a developer account.
      </p>
      <h2>Suspension</h2>
      <p>
        We can limit or close an account that breaks these terms or puts the service or other people
        at risk.
      </p>
      <h2>No warranty and limited liability</h2>
      <p>
        ${PRODUCT} is provided “as is”, without warranties of any kind. To the extent the law
        allows, we are not liable for indirect or consequential losses, lost data, lost profits or
        missed events arising from your use of ${PRODUCT}. Nothing here limits rights that the law
        does not allow to be limited.
      </p>
      <h2>Changes</h2>
      <p>
        We may update these terms and will change the date above when we do. Using ${PRODUCT} after
        a change means you accept the updated terms.
      </p>
      <p>How we handle your data is described in the <a href="/privacy">privacy policy</a>.</p>`,
  );

export const privacyPage = (): Part =>
  legalPage(
    'Privacy policy',
    `What ${PRODUCT} stores, why, and what you can do about it.`,
    html`<p>
        This page explains what ${PRODUCT} stores, why, who else sees it and how to remove it. We do
        not sell your data, show ads or use analytics trackers.
      </p>
      <h2>What we store</h2>
      <ul>
        <li>
          <strong>Account details:</strong> your name, email address, username and, if you set one,
          a hash of your password.
        </li>
        <li>
          <strong>Sign-in with Google, LinkedIn or GitHub:</strong> the basic profile that service
          shares with us, such as your name, email address, profile picture and account id, plus the
          tokens it issues for the sign-in. We do not receive your password for that service, and we
          do not ask to read your Google Calendar, mail or files.
        </li>
        <li>
          <strong>Calendar data:</strong> when you sign in and sync, your events, tasks, calendars,
          attached files and related settings are stored on our server. Synced data is not
          end-to-end encrypted.
        </li>
        <li>
          <strong>Devices and sessions:</strong> the devices you signed in from and when they last
          synced.
        </li>
        <li><strong>Usage limits:</strong> counts of assistant requests and tokens per day.</li>
        <li>
          <strong>Public content:</strong> reviews you write and, for developers, your publisher
          name and published extensions. These are visible to others.
        </li>
      </ul>
      <h2>What we use it for</h2>
      <p>
        To sign you in, sync your calendar, run the features you ask for, review extensions, and
        keep the service secure.
      </p>
      <h2>Data from Google</h2>
      <p>
        Information received from Google is used only to create your ${PRODUCT} account and sign you
        in. It is not sold, used for advertising or used to train AI models. Our use of it follows
        the
        <a href="https://developers.google.com/terms/api-services-user-data-policy"
          >Google API Services User Data Policy</a
        >, including its Limited Use requirements.
      </p>
      <h2>Who else processes it</h2>
      <ul>
        <li>
          <strong>AI providers (Groq and Google Gemini):</strong> when you use the assistant, voice
          or capture, the text, audio or image needed for that request is sent to them, which can
          include calendar details. They handle it under their own terms, and on Google's free tier
          Google may use it to improve its products. Do not send anything you want kept from them.
        </li>
        <li>
          <strong>Hosting, database and file storage providers</strong>, such as Supabase, which
          store data for us.
        </li>
        <li><strong>An email provider</strong>, which delivers sign-in and reset codes.</li>
        <li>
          <strong>Extensions you install</strong>, which can read data and contact services
          according to the permissions you approve. Their publishers are responsible for what they
          do with it.
        </li>
      </ul>
      <p>We may also disclose data when the law requires it.</p>
      <h2>Cookies and local storage</h2>
      <p>
        We use cookies to keep you signed in and browser storage for your calendar, session and
        preferences such as the theme. We do not use advertising or tracking cookies.
      </p>
      <h2>How long we keep it</h2>
      <p>
        We keep your data while your account exists. Deleting your account removes it from the live
        service. Copies in backups can remain until those backups are replaced or deleted, and
        public content or security logs may be kept where needed.
      </p>
      <h2>Your choices</h2>
      <ul>
        <li>Download your data from your account settings.</li>
        <li>Sign out a device, or sign it out and erase it, from your account settings.</li>
        <li>Delete your account from your account settings.</li>
        <li>
          Remove ${PRODUCT}'s access to your Google account at
          <a href="https://myaccount.google.com/connections">myaccount.google.com/connections</a>.
        </li>
      </ul>
      <h2>Contact and changes</h2>
      <p>
        For a privacy question or request, contact the person who runs this ${PRODUCT} server. If
        this policy changes, we will update it here and change the date above.
      </p>
      <p>See also the <a href="/terms">terms of service</a>.</p>`,
  );
