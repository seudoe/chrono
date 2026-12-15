import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  createSequentialIdGenerator,
  createUuidV7Generator,
  isInstallationId,
  isUuidV7,
  newAlertId,
  newConflictId,
  newDirectoryId,
  newGrantId,
  newImportBatchId,
  newItemId,
  newOpGroupId,
  newOpId,
  newSavedViewId,
  newVirtualFolderId,
  uuidV7Timestamp,
  type ItemId,
} from './index.js';

const fakeRandom = (seed: number) => {
  let x = seed;
  return (n: number) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      out[i] = x % 256;
    }
    return out;
  };
};

describe('isUuidV7', () => {
  it('accepts lowercase v7 UUIDs', () => {
    expect(isUuidV7('0193a5b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b')).toBe(true);
  });

  it.each([
    ['v4', '0193a5b4-7c1e-4d2a-9f3b-2c4d5e6f7a8b'],
    ['bad variant', '0193a5b4-7c1e-7d2a-cf3b-2c4d5e6f7a8b'],
    ['uppercase', '0193A5B4-7C1E-7D2A-9F3B-2C4D5E6F7A8B'],
    ['empty', ''],
  ])('rejects %s', (_label, value) => {
    expect(isUuidV7(value)).toBe(false);
  });
});

describe('createUuidV7Generator', () => {
  it('encodes the timestamp and produces valid v7 ids', () => {
    const gen = createUuidV7Generator({
      nowMs: () => 1_765_000_000_123,
      randomBytes: fakeRandom(1),
    });
    const id = gen.next();
    expect(isUuidV7(id)).toBe(true);
    expect(uuidV7Timestamp(id)).toBe(1_765_000_000_123);
  });

  it('is strictly increasing within a millisecond, across counter overflow and clock regressions', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 1, maxLength: 6000 }),
        (steps) => {
          let now = 1_765_000_000_000;
          const gen = createUuidV7Generator({
            nowMs: () => now,
            randomBytes: fakeRandom(7),
          });
          let prev = '';
          for (const step of steps) {
            now += step; // may go backwards
            const id = gen.next();
            if (!isUuidV7(id) || id <= prev) return false;
            prev = id;
          }
          return true;
        },
      ),
      { numRuns: 30 },
    );
  });

  it('rejects a randomBytes that returns too few bytes', () => {
    const gen = createUuidV7Generator({ nowMs: () => 1, randomBytes: () => new Uint8Array(0) });
    expect(() => gen.next()).toThrow(RangeError);
  });

  it('survives 5000 ids in the same millisecond (counter overflow)', () => {
    const gen = createUuidV7Generator({
      nowMs: () => 1_765_000_000_000,
      randomBytes: fakeRandom(3),
    });
    const ids = Array.from({ length: 5000 }, () => gen.next());
    expect(new Set(ids).size).toBe(5000);
    expect([...ids].sort()).toEqual(ids);
    expect(uuidV7Timestamp(ids[4999]!)).toBeGreaterThan(1_765_000_000_000);
  });
});

describe('createSequentialIdGenerator', () => {
  it('is deterministic, valid and increasing', () => {
    const a = createSequentialIdGenerator();
    const b = createSequentialIdGenerator();
    const ids = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(ids);
    expect(ids.every(isUuidV7)).toBe(true);
    expect([...ids].sort()).toEqual(ids);
    expect(uuidV7Timestamp(ids[0]!)).toBe(1_767_225_600_000);
  });

  it('newItemId narrows to a branded type', () => {
    const id: ItemId = newItemId(createSequentialIdGenerator(0));
    expect(isUuidV7(id)).toBe(true);
  });

  it('every typed constructor returns a fresh UUIDv7', () => {
    const gen = createSequentialIdGenerator();
    const makers = [
      newAlertId,
      newConflictId,
      newDirectoryId,
      newGrantId,
      newImportBatchId,
      newItemId,
      newOpGroupId,
      newOpId,
      newSavedViewId,
      newVirtualFolderId,
    ];
    const ids = makers.map((make) => make(gen));
    expect(ids.every(isUuidV7)).toBe(true);
    expect(new Set(ids).size).toBe(makers.length);
  });
});

describe('isInstallationId', () => {
  it('accepts publisher.name', () => {
    expect(isInstallationId('kalends.codeforces')).toBe(true);
    expect(isInstallationId('acme-labs.github-sync')).toBe(true);
  });

  it.each(['codeforces', 'Kalends.Codeforces', 'a.b.c', '.x', 'x.', '-a.b'])('rejects %j', (v) => {
    expect(isInstallationId(v)).toBe(false);
  });
});
