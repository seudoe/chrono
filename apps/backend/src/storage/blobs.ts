/** Where bigger things live: on this computer's disk, or in Supabase Storage. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { log } from '../log.js';
import type { Blobs } from './types.js';

const KEY = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

function checked(key: string): string {
  if (!KEY.test(key) || key.split('/').includes('..')) throw new Error(`Not a storage key: ${key}`);
  return key;
}

export function diskBlobs(root: string): Blobs {
  const base = resolve(root);
  const fileOf = (key: string): string => {
    const file = resolve(join(base, checked(key)));
    if (!file.startsWith(base + sep)) throw new Error(`Not a storage key: ${key}`);
    return file;
  };
  return {
    kind: 'disk',
    async put(key, data) {
      const file = fileOf(key);
      await mkdir(dirname(file), { recursive: true });
      const part = `${file}.part`;
      await writeFile(part, data, { mode: 0o600 });
      await rename(part, file);
    },
    async get(key) {
      try {
        return await readFile(fileOf(key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async delete(key) {
      await rm(fileOf(key), { force: true });
    },
  };
}

export interface SupabaseSettings {
  readonly url: string;
  readonly serviceRoleKey: string;
  readonly bucket: string;
  readonly fetch?: typeof fetch;
}

/**
 * Supabase Storage over its HTTP interface, with the project's service key: the bucket is private
 * and only this server reads it. The sign-in service of Supabase is not used.
 */
export async function supabaseBlobs(settings: SupabaseSettings): Promise<Blobs> {
  const call = settings.fetch ?? fetch;
  const root = settings.url.replace(/\/+$/, '');
  const headers = {
    authorization: `Bearer ${settings.serviceRoleKey}`,
    apikey: settings.serviceRoleKey,
  };
  const address = (key: string): string =>
    `${root}/storage/v1/object/${encodeURIComponent(settings.bucket)}/${checked(key)
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
  /** Tries again after a network failure or a server error. */
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const merged = new Headers(headers);
        new Headers(init.headers).forEach((value, name) => {
          merged.set(name, value);
        });
        const response = await call(url, { ...init, headers: merged });
        if (response.status < 500) return response;
        last = new Error(`Storage answered ${String(response.status)}`);
      } catch (error) {
        last = error;
      }
      await new Promise((done) => setTimeout(done, 250 * 2 ** attempt));
    }
    throw last instanceof Error ? last : new Error('Storage could not be reached.');
  };

  // The bucket is made on first use; "already there" is an answer, not an error.
  const made = await send(`${root}/storage/v1/bucket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: settings.bucket, name: settings.bucket, public: false }),
  });
  if (!made.ok && made.status !== 409 && !(await made.text()).includes('already exists')) {
    throw new Error(
      `Supabase Storage refused the bucket "${settings.bucket}" (${String(made.status)}).`,
    );
  }

  return {
    kind: 'supabase',
    async put(key, data) {
      const body = Buffer.from(data);
      const type = { 'content-type': 'application/octet-stream' };
      let response = await send(address(key), {
        method: 'POST',
        headers: { ...type, 'x-upsert': 'true' },
        body,
      });
      // An object that is already there is replaced with its own call.
      if (!response.ok) response = await send(address(key), { method: 'PUT', headers: type, body });
      if (!response.ok) {
        log('storage: upload failed', key, response.status, await response.text());
        throw new Error(`Supabase Storage refused ${key} (${String(response.status)}).`);
      }
    },
    async get(key) {
      const response = await send(address(key), { method: 'GET' });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      // Supabase says "not found" as a 400 or a 404 depending on the route.
      if (response.status === 404 || response.status === 400) return undefined;
      throw new Error(`Supabase Storage could not read ${key} (${String(response.status)}).`);
    },
    async delete(key) {
      const response = await send(address(key), { method: 'DELETE' });
      if (!response.ok && response.status !== 404 && response.status !== 400) {
        throw new Error(`Supabase Storage could not delete ${key} (${String(response.status)}).`);
      }
    },
  };
}
