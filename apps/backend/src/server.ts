/** `pnpm dev:server`: the backend as its own local process. */
import { log } from './log.js';
import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from './app.js';
import { ADMIN } from './auth.js';
import { loadConfig } from './config.js';
import { keepAlive } from './keepAlive.js';
import { hasMailService } from './mail.js';

// A value already set is kept, so .env.local wins over .env.
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const config = loadConfig(process.env);
if ((process.env.GROQ_API_KEYS ?? '').includes(',')) {
  log('Only the first key in GROQ_API_KEYS is used.');
}
// The web app's build output, found from where this file was built.
const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
const hasWeb = existsSync(`${webDir}/index.html`);
const server = await createServer(config, hasWeb ? { webDir } : {});
serve({ fetch: server.app.fetch, hostname: config.CHRONO_HOST, port: config.CHRONO_PORT }, () => {
  const ai = [
    config.GROQ_API_KEY === undefined ? undefined : 'Groq',
    config.GEMINI_API_KEY === undefined ? undefined : 'Gemini',
  ].filter(Boolean);
  log(`Kalends server on ${config.publicUrl}`);
  log(`Website: ${config.publicUrl}/`);
  log(hasWeb ? `Web app: ${config.publicUrl}/app` : 'Web app: not built (pnpm start:local)');
  log(`Extensions store: ${config.publicUrl}/store`);
  if (config.CHRONO_ADMIN_EMAIL !== undefined) {
    log(`Store admin: ${config.CHRONO_ADMIN_EMAIL} (sign in at /store with an email code)`);
  }
  if (config.localOnly) log(`Store admin (testing): ${ADMIN.email} / ${ADMIN.password}`);
  else if (config.CHRONO_ADMIN_EMAIL === undefined) {
    log('No store admin: set CHRONO_ADMIN_EMAIL to approve extensions.');
  }
  log(
    config.adminEmails.length === 0
      ? 'Admin page: no addresses listed (CHRONO_ADMIN_EMAILS); /admin signs nobody in.'
      : `Admin page: ${config.publicUrl}/admin (${String(config.adminEmails.length)} listed)`,
  );
  log(
    hasMailService(config)
      ? `Mail: sent through ${config.CHRONO_SMTP_HOST ?? ''}`
      : config.localOnly
        ? 'Mail: not set; codes are printed here.'
        : 'Mail: not set (CHRONO_SMTP_*); no codes can be sent.',
  );
  for (const [kind, set] of [
    ['people', server.deps.accounts],
    ['developers', server.deps.devAccounts],
  ] as const) {
    for (const provider of set.socialProviders) {
      log(
        `Redirect address for ${provider} (${kind}): ${config.publicUrl}/api/auth/${set.kind}/callback/${provider}`,
      );
    }
  }
  log(`Data: ${config.dataDir}`);
  log(`AI: ${ai.join(', then ') || 'placeholder replies (no key set)'}`);
  keepAlive(config);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    process.exit(0);
  });
}
