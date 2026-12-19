/**
 * `synqroy login` and `synqroy publish` (prompt 12 §8). The token comes from the marketplace website
 * and can only upload; it is kept in the person's home folder.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CliError } from './output.js';

export const DEFAULT_SERVER = 'https://synqroy.onrender.com';

const fileIn = (env: NodeJS.ProcessEnv): string =>
  join(
    env.SYNQROY_CONFIG_DIR ?? join(env.USERPROFILE ?? env.HOME ?? homedir(), '.synqroy'),
    'publish.json',
  );

/** The token goes only to an encrypted server, or one on this computer. */
function checkServer(address: string): string {
  const url = URL.parse(address);
  const local = url?.hostname === '127.0.0.1' || url?.hostname === 'localhost';
  if (url === null || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    throw new CliError(`Use an https server, or one on this computer: ${address}`);
  }
  return url.origin;
}

export function login(env: NodeJS.ProcessEnv, token: string, server = DEFAULT_SERVER): string {
  if (!token.startsWith('chx_')) {
    throw new CliError(
      'That is not a publishing token. Make one on the Publish page of the store.',
    );
  }
  const origin = checkServer(server);
  const file = fileIn(env);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({ server: origin, token }), { mode: 0o600 });
  chmodSync(file, 0o600);
  return origin;
}

export async function publish(
  env: NodeJS.ProcessEnv,
  path: string,
): Promise<{ id: string; version: string; server: string }> {
  const file = fileIn(env);
  if (!existsSync(file)) {
    throw new CliError('Sign in first: synqroy login --token <token from the store website>');
  }
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { server: string; token: string };
  const server = checkServer(saved.server);
  if (!existsSync(path)) throw new CliError(`${path} does not exist.`);
  let response: Response;
  try {
    response = await fetch(`${server}/v1/market/publish`, {
      method: 'POST',
      headers: { authorization: `Bearer ${saved.token}`, 'content-type': 'application/zip' },
      body: new Uint8Array(readFileSync(path)),
    });
  } catch {
    throw new CliError(`The server at ${server} could not be reached. Is it running?`);
  }
  const answer = (await response.json().catch(() => ({}))) as {
    id?: string;
    version?: string;
    error?: { message?: string };
  };
  if (!response.ok || answer.id === undefined || answer.version === undefined) {
    throw new CliError(answer.error?.message ?? `The server answered ${String(response.status)}.`);
  }
  return { id: answer.id, version: answer.version, server };
}
