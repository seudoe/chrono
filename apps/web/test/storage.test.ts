import 'fake-indexeddb/auto';
import '../src/platform/pageGlobals.js';
import { describe, expect, it, vi } from 'vitest';
import { secretCipher, storedKey } from '../src/platform/cipher.js';

describe('what a browser keeps for extensions', () => {
  it('still has the package files after a reload', async () => {
    const first = await import('../src/platform/files.js');
    await first.loadFiles();
    await first.writeFile('/extensions/a/1.0.0/main.js', 'export {}');
    await first.writeFile('/extensions/a/1.0.0/gone.js', 'x');
    await first.rm('/extensions/a/1.0.0/gone.js');
    vi.resetModules();
    const again = await import('../src/platform/files.js');
    await again.loadFiles();
    expect(await again.readdir('/extensions/a/1.0.0')).toEqual(['main.js']);
    expect(await again.readFile('/extensions/a/1.0.0/main.js', 'utf8')).toBe('export {}');
  });

  it('opens secrets sealed before a reload', async () => {
    const sealed = await secretCipher(storedKey()).encrypt('token');
    expect(await secretCipher(storedKey()).decrypt(sealed)).toBe('token');
  });
});
