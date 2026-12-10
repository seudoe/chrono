/** `pnpm dev:server`: the backend as its own local process. */
import { log } from './log.js';
import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createServer } from './app.js';
import { loadConfig } from './config.js';

// A value already set is kept, so .env.local wins over .env.
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const config = loadConfig(process.env);
if ((process.env.GROQ_API_KEYS ?? '').includes(',')) {
  log('Only the first key in GROQ_API_KEYS is used.');
}
const server = await createServer(config);
serve({ fetch: server.app.fetch, hostname: config.CHRONO_HOST, port: config.CHRONO_PORT }, () => {
  const ai = [
    config.GROQ_API_KEY === undefined ? undefined : 'Groq',
    config.GEMINI_API_KEY === undefined ? undefined : 'Gemini',
  ].filter(Boolean);
  log(`Chrono server on ${config.publicUrl}`);
  log(`Data: ${config.dataDir}`);
  log(`AI: ${ai.join(', then ') || 'placeholder replies (no key set)'}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    process.exit(0);
  });
}
