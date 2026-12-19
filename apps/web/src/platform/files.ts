/**
 * Stands in for `node:fs/promises`: installed extension packages, kept in memory and written through
 * to IndexedDB so they are still there next time.
 */
import { Buffer } from './buffer.js';

const files = new Map<string, Uint8Array>();
let database: IDBDatabase | undefined;

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('Storage failed.'));
    };
  });

const missing = (path: string): Error =>
  Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });

/** Reads what was saved before. Without IndexedDB (tests) everything stays in memory. */
export async function loadFiles(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const opening = indexedDB.open('synqroy-files', 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('files');
  };
  database = await done(opening);
  const store = database.transaction('files').objectStore('files');
  const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
  keys.forEach((key, i) => files.set(key as string, values[i] as Uint8Array));
}

async function save(
  changes: readonly (readonly [string, Uint8Array | undefined])[],
): Promise<void> {
  for (const [path, data] of changes) {
    if (data === undefined) files.delete(path);
    else files.set(path, data);
  }
  if (database === undefined) return;
  const transaction = database.transaction('files', 'readwrite');
  const store = transaction.objectStore('files');
  for (const [path, data] of changes) {
    if (data === undefined) store.delete(path);
    else store.put(data, path);
  }
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error ?? new Error('Storage failed.'));
    };
  });
}

const under = (path: string): string[] =>
  [...files.keys()].filter((k) => k === path || k.startsWith(`${path}/`));

export const mkdir = (): Promise<void> => Promise.resolve();

export function readFile(path: string, encoding: 'utf8'): Promise<string>;
export function readFile(path: string): Promise<Buffer>;
export function readFile(path: string, encoding?: 'utf8'): Promise<string | Buffer> {
  const data = files.get(path);
  if (data === undefined) return Promise.reject(missing(path));
  const buffer = Buffer.from(data);
  return Promise.resolve(encoding === undefined ? buffer : buffer.toString(encoding));
}

export const writeFile = (path: string, data: string | Uint8Array): Promise<void> =>
  save([[path, typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)]]);

export const rm = (path: string): Promise<void> => save(under(path).map((k) => [k, undefined]));

export async function rename(from: string, to: string): Promise<void> {
  const keys = under(from);
  if (keys.length === 0) throw missing(from);
  await save(
    keys.flatMap((k) => [
      [`${to}${k.slice(from.length)}`, files.get(k)] as const,
      [k, undefined] as const,
    ]),
  );
}

export function readdir(path: string): Promise<string[]> {
  const names = new Set(
    under(path)
      .filter((k) => k !== path)
      .map((k) => k.slice(path.length + 1).split('/')[0] ?? ''),
  );
  return names.size === 0 ? Promise.reject(missing(path)) : Promise.resolve([...names]);
}

/** Going back to an earlier version walks its folder. There are no links here. */
export function lstat(path: string): Promise<{
  size: number;
  isFile: () => boolean;
  isDirectory: () => boolean;
  isSymbolicLink: () => boolean;
}> {
  const data = files.get(path);
  if (data === undefined && under(path).length === 0) return Promise.reject(missing(path));
  return Promise.resolve({
    size: data?.byteLength ?? 0,
    isFile: () => data !== undefined,
    isDirectory: () => data === undefined,
    isSymbolicLink: () => false,
  });
}
