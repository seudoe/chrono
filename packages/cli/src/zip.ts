/**
 * A reproducible ZIP writer (prompt 07 §3.1, J8): sorted entries, fixed time and permissions.
 * The same files always give the same bytes.
 */
import { crc32, deflateRawSync } from 'node:zlib';

/** 1980-01-01 00:00, the earliest date the format holds. */
const DOS_TIME = 0;
const DOS_DATE = 0x21;
const UTF8 = 0x0800;
/** Made on Unix (3), regular file, rw-r--r--. */
const MADE_BY = (3 << 8) | 20;
const ATTRS = (0o100644 << 16) >>> 0;

export function zip(files: ReadonlyMap<string, Buffer>): Buffer {
  const names = [...files.keys()].sort();
  if (names.length > 0xffff) throw new Error('Too many files for a package.');
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const data = files.get(name) ?? Buffer.alloc(0);
    const encoded = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    // Tiny files and already compressed ones are stored; the app refuses very high ratios.
    const store = deflated.length >= data.length || data.length / deflated.length > 90;
    const body = store ? data : deflated;
    const method = store ? 0 : 8;
    const crc = crc32(data) >>> 0;

    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(UTF8, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(DOS_TIME, 10);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(encoded.length, 26);
    local.push(head, encoded, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(MADE_BY, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(UTF8, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(encoded.length, 28);
    entry.writeUInt32LE(ATTRS, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, encoded);
    offset += head.length + encoded.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
