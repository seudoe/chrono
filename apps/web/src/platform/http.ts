/** Stands in for `node:http`: a page cannot listen for a sign-in coming back. */
export const createServer = (): never => {
  throw new Error('This kind of sign-in needs the desktop app.');
};
