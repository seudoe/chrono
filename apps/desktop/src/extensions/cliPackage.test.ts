import { zip } from '@kalends/cli';
import { describe, expect, it } from 'vitest';
import { loadZip } from '@kalends/app/extensions/installer';

describe('a package written by the CLI', () => {
  it('passes every check the app makes on install', () => {
    const manifest = {
      manifestVersion: 1,
      id: 'acme.demo',
      displayName: 'Demo',
      version: '1.0.0',
      description: 'A demo.',
      engines: { kalends: '>=0.0.0', api: '^1.0.0' },
      main: 'dist/extension.js',
      platforms: ['desktop'],
      capabilities: { required: [] },
    };
    const files = new Map([
      ['manifest.json', Buffer.from(JSON.stringify(manifest))],
      ['dist/extension.js', Buffer.from('export {};\n'.repeat(4))],
      // Very repetitive content must not look like a zip bomb.
      ['assets/zeros.bin', Buffer.alloc(200_000)],
      ['assets/ünï.txt', Buffer.from('text '.repeat(100))],
    ]);
    const result = loadZip(zip(files), { dev: false, appVersion: '0.0.0' });
    if (!result.ok) throw new Error(result.error.message);
    expect([...result.value.files.keys()].sort()).toEqual([...files.keys()].sort());
    expect(result.value.files.get('assets/zeros.bin')?.length).toBe(200_000);
  });
});
