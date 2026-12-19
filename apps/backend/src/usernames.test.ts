import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { openStorage } from './storage/index.js';
import { baseUsername, pickUsername, usernameStore } from './usernames.js';

describe('usernames', () => {
  it('take the part of the email before the @, in small safe letters', () => {
    expect(baseUsername('Ada@Example.com')).toBe('ada');
    expect(baseUsername('ada.lovelace+work@example.com')).toBe('ada-lovelace-work');
    expect(baseUsername('007@example.com')).toBe('u007');
    expect(baseUsername('...@example.com')).toBe('user');
    expect(baseUsername('')).toBe('user');
    expect(baseUsername(`${'a'.repeat(80)}@example.com`)).toHaveLength(35);
  });

  it('add the lowest free number on a clash, and never hand out an address of the server', async () => {
    const taken = new Set(['a', 'a2']);
    expect(await pickUsername('a@gmail.com', (n) => taken.has(n))).toBe('a3');
    expect(await pickUsername('b@gmail.com', (n) => taken.has(n))).toBe('b');
    expect(await pickUsername('admin@gmail.com', () => false)).toBe('admin2');
    expect(await pickUsername('Store@gmail.com', () => false)).toBe('store2');
  });

  it('are kept: one per account, the same each time, and found again by name', async () => {
    const storage = await openStorage({
      ...loadConfig({ SYNQROY_DATA_DIR: mkdtempSync(join(tmpdir(), 'synqroy-names-')) }),
    });
    const names = await usernameStore(storage.scope('user'));
    expect(await names.forUser('u1', 'a@gmail.com')).toBe('a');
    expect(await names.forUser('u2', 'a@yahoo.com')).toBe('a2');
    expect(await names.forUser('u1', 'changed@gmail.com')).toBe('a');
    expect(await names.userOf('a2')).toBe('u2');
    expect(await names.userOf('nobody')).toBeUndefined();
    await storage.close();
  });
});
