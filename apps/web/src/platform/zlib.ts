/** Stands in for `node:zlib`: what reading an extension package needs. */
import { Inflate } from 'fflate';
import { Buffer } from './buffer.js';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = (TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Feeds the input in small pieces, so a bomb is stopped soon after it passes the limit. */
export function inflateRawSync(data: Uint8Array, options: { maxOutputLength: number }): Buffer {
  const parts: Uint8Array[] = [];
  const state = { size: 0, finished: false };
  const inflate = new Inflate((chunk, final) => {
    state.size += chunk.length;
    if (state.size > options.maxOutputLength) throw new RangeError('The output is too large.');
    parts.push(chunk);
    state.finished = final;
  });
  const STEP = 4096;
  for (let at = 0; at < data.length; at += STEP) {
    inflate.push(data.subarray(at, at + STEP), at + STEP >= data.length);
  }
  if (!state.finished) throw new Error('The data is not complete.');
  return Buffer.concat(parts);
}
