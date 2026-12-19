// The real package reader and the extension rules, on the browser's stand-ins for Node.
import '../src/platform/pageGlobals.js';
import { deflateSync } from 'fflate';
import { createHash as nodeHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { newKey, secretCipher } from '../src/platform/cipher.js';
import { createHash, randomBytes } from '../src/platform/crypto.js';
import { createServer } from '../src/platform/http.js';
import { isIP } from '../src/platform/net.js';
import * as files from '../src/platform/files.js';
import { dirname, join } from '../src/platform/path.js';
import { crc32, inflateRawSync } from '../src/platform/zlib.js';

describe('the browser stand-ins for Node', () => {
  it('hashes and makes random tokens like Node does', () => {
    const expected = nodeHash('sha256').update('abc').digest('hex');
    expect(createHash('sha256').update('a').update('bc').digest('hex')).toBe(expected);
    const url = createHash('sha256').update('abc').digest('base64url');
    expect(url).toBe(nodeHash('sha256').update('abc').digest('base64url'));
    expect(randomBytes(18).toString('base64url')).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(() => createHash('md5')).toThrow();
  });

  it('unpacks compressed data and stops at the limit', () => {
    const text = new TextEncoder().encode('synqroy '.repeat(5000));
    const packed = deflateSync(text);
    const out = inflateRawSync(packed, { maxOutputLength: text.length + 1 });
    expect(crc32(out)).toBe(crc32(text));
    expect(out).toHaveLength(text.length);
    expect(() => inflateRawSync(packed, { maxOutputLength: 100 })).toThrow('too large');
    expect(() => inflateRawSync(packed.subarray(0, 8), { maxOutputLength: 1e6 })).toThrow();
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('keeps files in folders', async () => {
    await files.mkdir();
    await files.writeFile(join('/x', 'a.tmp', 'manifest.json'), '{}');
    await files.rename('/x/a.tmp', '/x/a');
    expect(await files.readFile('/x/a/manifest.json', 'utf8')).toBe('{}');
    expect((await files.readFile('/x/a/manifest.json')).length).toBe(2);
    expect(await files.readdir('/x')).toEqual(['a']);
    expect(dirname('/x/a/manifest.json')).toBe('/x/a');
    // Going back to an earlier version walks its folder like this.
    expect(await files.readdir(join('/x/a', ''))).toEqual(['manifest.json']);
    expect((await files.lstat('/x/a')).isDirectory()).toBe(true);
    expect((await files.lstat('/x/a/manifest.json')).size).toBe(2);
    await files.rm('/x/a');
    await expect(files.readdir('/x')).rejects.toThrow('ENOENT');
    await expect(files.readFile('/x/a/manifest.json')).rejects.toThrow('ENOENT');
    await expect(files.rename('/none', '/other')).rejects.toThrow('ENOENT');
    await expect(files.lstat('/x')).rejects.toThrow('ENOENT');
    await files.loadFiles();
  });

  it('tells addresses from names and cannot listen', () => {
    expect([isIP('10.0.0.1'), isIP('::1'), isIP('api.example.com'), isIP('999.1.1.1')]).toEqual([
      4, 6, 0, 0,
    ]);
    expect(createServer).toThrow('desktop app');
  });

  it('seals secrets with a key that cannot be read out', async () => {
    const key = await newKey();
    expect(key.extractable).toBe(false);
    const cipher = secretCipher(() => Promise.resolve(key));
    expect(await cipher.available()).toBe(true);
    const sealed = await cipher.encrypt('a token');
    expect(sealed.toString('utf8')).not.toContain('a token');
    expect(await cipher.decrypt(sealed)).toBe('a token');
  });
});
