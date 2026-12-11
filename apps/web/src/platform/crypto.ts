/** Stands in for `node:crypto`. */
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from './buffer.js';

export const randomUUID = (): string => crypto.randomUUID();
export const randomBytes = (length: number): Buffer =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(length)));

interface Hasher {
  update(data: string | Uint8Array): Hasher;
  digest(): Buffer;
  digest(encoding: 'hex' | 'base64' | 'base64url'): string;
}

export function createHash(algorithm: string): Hasher {
  if (algorithm !== 'sha256') throw new Error(`No ${algorithm} here.`);
  const hash = sha256.create();
  const api = {
    update(data: string | Uint8Array) {
      hash.update(typeof data === 'string' ? new TextEncoder().encode(data) : data);
      return api;
    },
    digest(encoding?: 'hex' | 'base64' | 'base64url') {
      const out = Buffer.from(hash.digest());
      return encoding === undefined ? out : out.toString(encoding);
    },
  };
  return api as Hasher;
}
