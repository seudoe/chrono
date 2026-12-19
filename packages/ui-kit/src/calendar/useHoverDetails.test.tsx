// @vitest-environment jsdom
import type { IanaZone } from '@synqroy/core';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventChip } from './EventChip.js';
import { allDay } from './fixtures.js';
import { CalendarProvider } from './settings.js';
import { HOVER_DETAILS_DELAY_MS } from './useHoverDetails.js';

const entry = allDay('Hack night', '2026-03-10', '2026-03-11');
const chip = (): HTMLElement => {
  const { container } = render(
    <CalendarProvider settings={{ zone: 'UTC' as IanaZone }}>
      <EventChip entry={entry} />
    </CalendarProvider>,
  );
  const button = container.querySelector('button');
  if (button === null) throw new Error('no chip');
  return button;
};
const enter = (el: Element, pointerType = 'mouse', buttons = 0): void => {
  const e = new MouseEvent('pointerover', { bubbles: true, buttons });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  fireEvent(el, e);
};
const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const card = (): Element | null => document.querySelector('[data-hover-details]');

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('resting the mouse on an entry', () => {
  it('shows its details after the delay, and not before', () => {
    enter(chip());
    wait(HOVER_DETAILS_DELAY_MS - 1);
    expect(card()).toBeNull();
    wait(1);
    expect(card()?.textContent).toContain('Hack night');
  });

  it('closes when the mouse leaves, on a press, a key or a scroll', () => {
    const el = chip();
    const ways = [
      () => fireEvent(el, new MouseEvent('pointerout', { bubbles: true })),
      () => fireEvent(el, new MouseEvent('pointerdown', { bubbles: true })),
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.scroll(window),
    ];
    for (const close of ways) {
      enter(el);
      wait(HOVER_DETAILS_DELAY_MS);
      expect(card()).not.toBeNull();
      act(() => {
        close();
      });
      expect(card()).toBeNull();
    }
  });

  it('stays shut for touch, during a drag, and for an entry that has gone', () => {
    const el = chip();
    enter(el, 'touch');
    wait(HOVER_DETAILS_DELAY_MS);
    expect(card()).toBeNull();
    enter(el, 'mouse', 1);
    wait(HOVER_DETAILS_DELAY_MS);
    expect(card()).toBeNull();
    enter(el);
    Object.defineProperty(el, 'isConnected', { value: false });
    wait(HOVER_DETAILS_DELAY_MS);
    expect(card()).toBeNull();
  });
});
