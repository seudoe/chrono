import { describe, expect, it } from 'vitest';
import { zoneOffsetLabel } from './DateTime.js';

describe('zoneOffsetLabel', () => {
  it('formats UTC and fractional offsets', () => {
    const at = new Date('2026-01-15T12:00:00Z');
    expect(zoneOffsetLabel('UTC', at)).toBe('UTC');
    expect(zoneOffsetLabel('Asia/Kolkata', at)).toBe('UTC+05:30');
    expect(zoneOffsetLabel('America/New_York', at)).toBe('UTC-05:00');
  });
});
