import { describe, expect, it } from 'vitest';
import { updateChannel, updatesAllowed } from './updater.js';

describe('updater policy', () => {
  it('never updates unpackaged builds, and honours the setting and the env switch', () => {
    expect(updatesAllowed(false, {}, {})).toBe(false);
    expect(updatesAllowed(true, {}, {})).toBe(true);
    expect(updatesAllowed(true, { 'updates.enabled': false }, {})).toBe(false);
    expect(updatesAllowed(true, {}, { KALENDS_DISABLE_UPDATES: '1' })).toBe(false);
  });
  it('defaults to the stable channel', () => {
    expect(updateChannel({})).toBe('stable');
    expect(updateChannel({ 'updates.channel': 'beta' })).toBe('beta');
    expect(updateChannel({ 'updates.channel': 'nightly' })).toBe('stable');
  });
});
