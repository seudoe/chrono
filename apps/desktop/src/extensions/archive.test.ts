import { describe, expect, it } from 'vitest';
import { makeZip } from '../../test/zip.js';
import { checkEntryName, readArchive } from '@chrono/app/extensions/archive';

const reason = (r: ReturnType<typeof readArchive>): string =>
  r.ok ? '' : ((r.error.details as { reason?: string } | undefined)?.reason ?? r.error.message);

describe('@security G9 package archive', () => {
  it('reads a normal package', () => {
    const r = readArchive(
      makeZip([
        { name: 'manifest.json', data: '{"a":1}' },
        { name: 'dist/extension.js', data: 'export {}', method: 0 },
        { name: 'dist/', data: '' },
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.entries.map((e) => e.path).sort()).toEqual([
        'dist/extension.js',
        'manifest.json',
      ]);
      expect(r.value.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it.each([
    ['../evil.js', /escapes/],
    ['a/../../evil.js', /escapes/],
    ['/etc/passwd', /absolute/],
    ['C:/Windows/x.dll', /drive/],
    [String.raw`a\b.js`, /backslash/],
    ['dist/CON.js', /device/],
    ['dist/a:b.js', /Windows rejects/],
    ['dist/trailing.', /Windows rejects/],
    ['__host/host.js', /reserved/],
    ['a/./b', /escapes/],
  ])('refuses the name %s', (name, why) => {
    const r = readArchive(makeZip([{ name, data: 'x' }]));
    expect(r.ok).toBe(false);
    expect(reason(r)).toMatch(why);
  });

  it('refuses symlinks, hardlink-like and device entries', () => {
    expect(
      reason(readArchive(makeZip([{ name: 'link', data: '/etc/passwd', mode: 0o120777 }]))),
    ).toMatch(/link or special/);
    expect(reason(readArchive(makeZip([{ name: 'dev', data: '', mode: 0o020666 }])))).toMatch(
      /link or special/,
    );
    expect(
      reason(readArchive(makeZip([{ name: 'junction', data: 'x', dosAttrs: 0x400 }]))),
    ).toMatch(/link/);
    expect(readArchive(makeZip([{ name: 'ok.txt', data: 'x', mode: 0o100644 }])).ok).toBe(true);
  });

  it('refuses case-insensitive and unicode duplicates', () => {
    expect(
      reason(
        readArchive(
          makeZip([
            { name: 'a.js', data: '1' },
            { name: 'A.JS', data: '2' },
          ]),
        ),
      ),
    ).toMatch(/twice/);
    expect(
      reason(
        readArchive(
          makeZip([
            { name: 'caf\u00e9.js', data: '1' },
            { name: 'cafe\u0301.js', data: '2' },
          ]),
        ),
      ),
    ).toMatch(/twice/);
  });

  it('refuses a zip bomb by ratio', () => {
    const r = readArchive(makeZip([{ name: 'bomb.bin', data: Buffer.alloc(5 * 1024 * 1024) }]));
    expect(reason(r)).toMatch(/suspiciously/);
  });

  it('refuses too many bytes and oversized files', () => {
    const noise = (n: number): Buffer =>
      Buffer.from(Array.from({ length: n }, (_, i) => (i * 2654435761) >>> 24));
    const big = makeZip([{ name: 'a.bin', data: noise(300_000), method: 0 }]);
    expect(
      readArchive(big, {
        maxEntries: 10,
        maxTotalBytes: 1000,
        maxFileBytes: 1_000_000,
        maxRatio: 100,
        maxArchiveBytes: 10_000_000,
      }).ok,
    ).toBe(false);
    expect(
      reason(
        readArchive(big, {
          maxEntries: 10,
          maxTotalBytes: 10_000_000,
          maxFileBytes: 1000,
          maxRatio: 100,
          maxArchiveBytes: 10_000_000,
        }),
      ),
    ).toMatch(/larger than/);
    expect(
      reason(
        readArchive(big, {
          maxEntries: 10,
          maxTotalBytes: 10_000_000,
          maxFileBytes: 10_000_000,
          maxRatio: 100,
          maxArchiveBytes: 1000,
        }),
      ),
    ).toMatch(/too large/);
  });

  it('refuses too many entries', () => {
    const many = makeZip(
      Array.from({ length: 30 }, (_, i) => ({ name: `f${String(i)}.txt`, data: 'x' })),
    );
    expect(
      reason(
        readArchive(many, {
          maxEntries: 10,
          maxTotalBytes: 1e6,
          maxFileBytes: 1e6,
          maxRatio: 100,
          maxArchiveBytes: 1e6,
        }),
      ),
    ).toMatch(/more than/);
  });

  it('refuses lying sizes, bad checksums, overlap and encryption', () => {
    expect(reason(readArchive(makeZip([{ name: 'a', data: 'hello', fakeSize: 2 }])))).toMatch(
      /size|cannot be unpacked/,
    );
    expect(
      reason(readArchive(makeZip([{ name: 'a', data: 'hello', method: 0, fakeCrc: 1 }]))),
    ).toMatch(/checksum/);
    expect(reason(readArchive(makeZip([{ name: 'a', data: 'hello', flags: 1 }])))).toMatch(
      /encrypted/,
    );
    expect(
      reason(
        readArchive(
          makeZip(
            [
              { name: 'a', data: 'hello' },
              { name: 'b', data: 'hello' },
            ],
            { overlapSecondOnFirst: true },
          ),
        ),
      ),
    ).toMatch(/overlap/);
  });

  it('refuses a file nested inside a file, and non-zip input', () => {
    expect(
      reason(
        readArchive(
          makeZip([
            { name: 'a', data: '1' },
            { name: 'a/b', data: '2' },
          ]),
        ),
      ),
    ).toMatch(/inside a file/);
    expect(readArchive(Buffer.from('not a zip at all, definitely')).ok).toBe(false);
    expect(readArchive(Buffer.alloc(0)).ok).toBe(false);
    const truncated = makeZip([{ name: 'a', data: 'hello' }]).subarray(0, 40);
    expect(readArchive(truncated).ok).toBe(false);
  });

  it('checks names directly', () => {
    expect(checkEntryName('dist/ui/index.html')).toMatchObject({ ok: true, dir: false });
    expect(checkEntryName('dist/')).toMatchObject({ ok: true, dir: true });
    expect(checkEntryName('a\0b').ok).toBe(false);
  });
});
