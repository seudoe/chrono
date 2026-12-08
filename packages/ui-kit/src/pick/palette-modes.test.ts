import { describe, expect, it } from 'vitest';
import { type PaletteMode, parsePaletteInput } from './palette-modes.js';

const all = new Set<PaletteMode>(['commands', 'goto', 'tags', 'views', 'help']);

describe('parsePaletteInput', () => {
  it('reads the mode from the prefix and trims the query', () => {
    expect(parsePaletteInput('> toggle', all)).toEqual({ mode: 'commands', query: 'toggle' });
    expect(parsePaletteInput('#work', all)).toEqual({ mode: 'tags', query: 'work' });
    expect(parsePaletteInput('@ this week', all)).toEqual({ mode: 'views', query: 'this week' });
    expect(parsePaletteInput('?', all)).toEqual({ mode: 'help', query: '' });
    expect(parsePaletteInput('  dentist ', all)).toEqual({ mode: 'goto', query: 'dentist' });
  });

  it('treats a prefix of an unavailable mode as plain text', () => {
    const noTags = new Set<PaletteMode>(['commands', 'goto', 'help']);
    expect(parsePaletteInput('#1 priority', noTags)).toEqual({
      mode: 'goto',
      query: '#1 priority',
    });
  });
});
