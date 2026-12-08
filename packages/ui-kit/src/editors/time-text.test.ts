import { describe, expect, it } from 'vitest';
import { formatTime, parseTimeText, timeSuggestions, timeToMinutes } from './time-text.js';

describe('parseTimeText', () => {
  it.each([
    ['4p', '16:00'],
    ['4pm', '16:00'],
    ['4:30pm', '16:30'],
    ['4:30 PM', '16:30'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['16:30', '16:30'],
    ['1630', '16:30'],
    ['9', '09:00'],
    ['0:05', '00:05'],
    ['noon', '12:00'],
    ['midnight', '00:00'],
    ['7 a.m.', '07:00'],
  ])('%s → %s', (input, expected) => {
    expect(parseTimeText(input)).toBe(expected);
  });

  it.each(['', 'abc', '24:00', '13pm', '0am', '4:60', '4:5'])('rejects %j', (input) => {
    expect(parseTimeText(input)).toBeNull();
  });
});

describe('formatTime', () => {
  it('formats both styles', () => {
    expect(formatTime('00:00', true)).toBe('12:00 AM');
    expect(formatTime('12:30', true)).toBe('12:30 PM');
    expect(formatTime('16:05', true)).toBe('4:05 PM');
    expect(formatTime('16:05', false)).toBe('16:05');
  });
});

describe('timeSuggestions', () => {
  it('steps through the day', () => {
    expect(timeSuggestions(30)).toHaveLength(48);
    expect(timeSuggestions(15).slice(0, 2)).toEqual(['00:00', '00:15']);
    expect(timeToMinutes('16:30')).toBe(990);
  });
});
