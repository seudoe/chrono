/** Stands in for `node:fs`: there are no folders or backup files in a browser. */
export const mkdirSync = (): void => undefined;
export const readdirSync = (): string[] => [];
export const rmSync = (): void => undefined;
export const statSync = (): never => {
  throw new Error('There are no files here.');
};
