/** Stands in for `node:path`. */
export const join = (...parts: string[]): string => parts.join('/').replace(/\/{2,}/g, '/');
