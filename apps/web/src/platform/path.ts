/** Stands in for `node:path`. */
export const join = (...parts: string[]): string =>
  parts
    .filter((p) => p !== '')
    .join('/')
    .replace(/\/{2,}/g, '/');
export const dirname = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
export const sep = '/';
