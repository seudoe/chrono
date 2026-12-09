/** Minimal ZIP writer for tests: can produce hostile archives that real tools refuse to. */
import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipItem {
  readonly name: string;
  readonly data?: Buffer | string;
  readonly method?: 0 | 8;
  /** Unix mode (e.g. 0o120777 for a symlink); sets "made by Unix". */
  readonly mode?: number;
  readonly flags?: number;
  /** Lie about the uncompressed size / CRC (to test size and checksum checks). */
  readonly fakeSize?: number;
  readonly fakeCrc?: number;
  readonly dosAttrs?: number;
}

export function makeZip(
  items: readonly ZipItem[],
  opts: { overlapSecondOnFirst?: boolean } = {},
): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  let firstOffset = 0;
  items.forEach((it, index) => {
    const name = Buffer.from(it.name, 'utf8');
    const raw = Buffer.from(it.data ?? '');
    const method = it.method ?? 8;
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const crc = it.fakeCrc ?? crc32(raw) >>> 0;
    const size = it.fakeSize ?? raw.length;
    const flags = (it.flags ?? 0) | 0x800;
    const localOffset = opts.overlapSecondOnFirst && index === 1 ? firstOffset : offset;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    if (!(opts.overlapSecondOnFirst && index === 1)) {
      parts.push(local, name, body);
      if (index === 0) {
        firstOffset = offset;
      }
      offset += 30 + name.length + body.length;
    }
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(it.mode === undefined ? 20 : (3 << 8) | 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(flags, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(size, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE((((it.mode ?? 0) << 16) | (it.dosAttrs ?? 0)) >>> 0, 38);
    c.writeUInt32LE(localOffset, 42);
    central.push(c, name);
  });
  const cen = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(items.length, 8);
  eocd.writeUInt16LE(items.length, 10);
  eocd.writeUInt32LE(cen.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cen, eocd]);
}
