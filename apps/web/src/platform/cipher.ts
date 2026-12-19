/**
 * Encrypts what extensions keep secret (tokens). The key is made here and can be used but never
 * read out, so copying the stored data elsewhere gives nothing.
 */
import type { SecretCipher } from '@synqroy/host/mainHandlers';
import { Buffer } from './buffer.js';

const IV_BYTES = 12;

export function secretCipher(key: () => Promise<CryptoKey>): SecretCipher {
  return {
    available: () => Promise.resolve(true),
    async encrypt(plain) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const data = new TextEncoder().encode(plain);
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), data);
      return Buffer.concat([iv, new Uint8Array(sealed)]);
    },
    async decrypt(blob) {
      const bytes = new Uint8Array(blob);
      const opened = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES) },
        await key(),
        bytes.slice(IV_BYTES),
      );
      return new TextDecoder().decode(opened);
    },
  };
}

export const newKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

/** The one key, made on first use and kept in IndexedDB. */
export function storedKey(): () => Promise<CryptoKey> {
  const done = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('Storage failed.'));
      };
    });
  let found: Promise<CryptoKey> | undefined;
  const load = async (): Promise<CryptoKey> => {
    const opening = indexedDB.open('synqroy-key', 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('key');
    };
    const database = await done(opening);
    const store = () => database.transaction('key', 'readwrite').objectStore('key');
    const saved = (await done(store().get('secrets'))) as CryptoKey | undefined;
    if (saved !== undefined) return saved;
    const made = await newKey();
    await done(store().put(made, 'secrets'));
    return made;
  };
  return () => (found ??= load());
}
