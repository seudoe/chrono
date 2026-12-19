import type { Directory, DirectoryId } from '@synqroy/core';
import { describe, expect, it } from 'vitest';
import { directoryOptions, isValidDirectoryName } from './directory-model.js';

function dir(
  id: string,
  name: string,
  parentId: string | null,
  extra: Partial<Directory> = {},
): Directory {
  return {
    id: id as DirectoryId,
    parentId: parentId as DirectoryId | null,
    name,
    kind: 'normal',
    hidden: false,
    ...extra,
  } as Directory;
}

const dirs = [
  dir('w', 'Work', null),
  dir('p', 'Projects', 'w'),
  dir('m', 'Synced', null, { kind: 'mount' }),
  dir('h', 'Hidden', null, { hidden: true }),
  dir('hc', 'Child', 'h'),
  dir('d', 'Gone', 'w', { deletedAt: '2026-01-01T00:00:00Z' as Directory['deletedAt'] }),
];

describe('directoryOptions', () => {
  it('builds sorted full paths and skips hidden/deleted subtrees', () => {
    expect(directoryOptions(dirs).map((o) => o.path)).toEqual([
      'Synced',
      'Work',
      'Work / Projects',
    ]);
  });
  it('flags mounts and filters by query', () => {
    expect(directoryOptions(dirs, ' proj ')).toEqual([
      { id: 'p', path: 'Work / Projects', isMount: false },
    ]);
    expect(directoryOptions(dirs, 'sync')[0]?.isMount).toBe(true);
  });
  it('survives parent cycles', () => {
    expect(directoryOptions([dir('a', 'A', 'b'), dir('b', 'B', 'a')])).toEqual([]);
  });
});

describe('isValidDirectoryName', () => {
  it('rejects empty and slashed names', () => {
    expect(isValidDirectoryName('  ')).toBe(false);
    expect(isValidDirectoryName('a/b')).toBe(false);
    expect(isValidDirectoryName(' Ok ')).toBe(true);
  });
});
