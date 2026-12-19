/** Builds extension packages for tests: an uncompressed ZIP is all a `.chx` needs to be. */
import { crc32 } from 'node:zlib';

export function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const path = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(path.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(head, path, data);
    central.push(entry, path);
    offset += 30 + path.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export const SHARED_URL = 'https://api.example.com/list';

export function extensionPackage(
  id: string,
  version: string,
  more: Record<string, unknown> = {},
): Buffer {
  const manifest = {
    manifestVersion: 1,
    id,
    displayName: 'Contest list',
    version,
    description: 'Shows upcoming contests',
    categories: ['Education'],
    engines: { synqroy: '>=0.0.0', api: '^1.0.0' },
    main: 'main.js',
    platforms: ['desktop'],
    capabilities: { required: ['network'], optional: [] },
    network: { origins: ['https://api.example.com'] },
    privacy: {
      transmits: [{ origin: 'https://api.example.com', purpose: 'Read', dataCategories: ['none'] }],
    },
    sharedData: [{ url: SHARED_URL, maxAgeMinutes: 60 }],
    activationEvents: ['onStartupFinished'],
    contributes: {},
    ...more,
  };
  return zip({
    'manifest.json': JSON.stringify(manifest),
    'main.js': `// ${version}`,
    'README.md': 'Read me',
  });
}
