import { describe, expect, it } from 'vitest';
import { nextZoom, savedZoom, zoomShortcut } from './zoom.js';

const key = (k: string, extra: Partial<Parameters<typeof zoomShortcut>[0]> = {}) => ({
  type: 'keyDown',
  key: k,
  control: true,
  meta: false,
  alt: false,
  ...extra,
});

describe('zoom keys', () => {
  it('reads Ctrl with plus, minus and zero on Windows and Linux', () => {
    expect(zoomShortcut(key('='), false)).toBe('in');
    expect(zoomShortcut(key('+'), false)).toBe('in');
    expect(zoomShortcut(key('-'), false)).toBe('out');
    expect(zoomShortcut(key('_'), false)).toBe('out');
    expect(zoomShortcut(key('0'), false)).toBe('reset');
  });

  it('reads Cmd on a Mac, and not Ctrl', () => {
    expect(zoomShortcut(key('=', { control: false, meta: true }), true)).toBe('in');
    expect(zoomShortcut(key('='), true)).toBeUndefined();
    expect(zoomShortcut(key('=', { control: false, meta: true }), false)).toBeUndefined();
  });

  it('leaves other keys, key releases and Alt combinations alone', () => {
    expect(zoomShortcut(key('a'), false)).toBeUndefined();
    expect(zoomShortcut(key('=', { type: 'keyUp' }), false)).toBeUndefined();
    expect(zoomShortcut(key('=', { alt: true }), false)).toBeUndefined();
    expect(zoomShortcut(key('=', { control: false }), false)).toBeUndefined();
  });
});

describe('zoom levels', () => {
  it('steps, stops at the ends and resets', () => {
    expect(nextZoom(0, 'in')).toBe(0.5);
    expect(nextZoom(0, 'out')).toBe(-0.5);
    expect(nextZoom(5, 'in')).toBe(5);
    expect(nextZoom(-3, 'out')).toBe(-3);
    expect(nextZoom(2.5, 'reset')).toBe(0);
  });

  it('takes only a usable saved level', () => {
    expect(savedZoom(1.5)).toBe(1.5);
    expect(savedZoom(99)).toBe(5);
    expect(savedZoom('big')).toBe(0);
    expect(savedZoom(Number.NaN)).toBe(0);
    expect(savedZoom(undefined)).toBe(0);
  });
});
