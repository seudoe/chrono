/** Stands in for `node:crypto` in the data worker. */
export const randomUUID = (): string => crypto.randomUUID();
export const randomBytes = (length: number): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(length));
