/** Node's `Buffer` for the page, with the one encoding the polyfill lacks. */
// The npm package of that name, which runs in a browser.
import { Buffer as Polyfill } from 'buffer';

type NodeBuffer = typeof globalThis.Buffer;
type Text = (this: Uint8Array, encoding?: string, start?: number, end?: number) => string;

const Buffer: NodeBuffer = Polyfill;
const prototype = Buffer.prototype as unknown as { toString: Text };
const plain = prototype.toString;
prototype.toString = function (encoding, start, end) {
  if (encoding !== 'base64url') return plain.call(this, encoding, start, end);
  const base64 = plain.call(this, 'base64', start, end);
  return base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

export { Buffer };
