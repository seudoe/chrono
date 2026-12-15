import type { IanaZone, PlainDate } from '@kalends/core';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entryColorStyle } from './EntryParts.js';
import { allDay } from './fixtures.js';
import { MonthGrid } from './MonthGrid.js';
import { CalendarProvider } from './settings.js';
import { TimeGrid } from './TimeGrid.js';
import { YearView } from './YearView.js';

const DATE = '2026-03-10' as PlainDate;
const view = (children: ReactNode) =>
  render(<CalendarProvider settings={{ zone: 'UTC' as IanaZone }}>{children}</CalendarProvider>);

/** What the browser sends for a double click. */
const doubleClick = (el: Element): void => {
  fireEvent.click(el, { detail: 1 });
  fireEvent.click(el, { detail: 2 });
  fireEvent.doubleClick(el, { detail: 2 });
};
const wait = (): void => {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A click adds on the date and a double click only opens it. */
function check(el: () => Element, onCreate: unknown, onOpen: unknown, date: string): void {
  fireEvent.click(el(), { detail: 1 });
  wait();
  expect(onCreate).toHaveBeenCalledExactlyOnceWith(date);
  expect(onOpen).not.toHaveBeenCalled();
  doubleClick(el());
  wait();
  expect(onCreate).toHaveBeenCalledOnce();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(date);
}

const find = (selector: string) => (): Element => {
  const el = document.querySelector(selector);
  if (el === null) throw new Error(selector);
  return el;
};

describe('clicking a date', () => {
  it('in a month, on the day and on its number', () => {
    for (const selector of [`[data-date="${DATE}"]`, `[data-date="${DATE}"] [data-number]`]) {
      const onCreate = vi.fn();
      const onOpen = vi.fn();
      view(
        <MonthGrid date={DATE} entries={[]} label="March" onCreate={onCreate} onOpenDay={onOpen} />,
      );
      check(find(selector), onCreate, onOpen, DATE);
      cleanup();
    }
  });

  it('in a year', () => {
    const onCreate = vi.fn();
    const onOpen = vi.fn();
    view(
      <YearView
        date={DATE}
        counts={new Map()}
        label="2026"
        onCreate={onCreate}
        onOpenDay={onOpen}
      />,
    );
    check(find(`[data-date="${DATE}"]`), onCreate, onOpen, DATE);
  });

  it('in a week, on the header and the all-day cell', () => {
    for (const selector of ['[role="columnheader"]', '[role="gridcell"]']) {
      const onCreate = vi.fn();
      const onOpen = vi.fn();
      view(
        <TimeGrid
          startDate={DATE}
          days={1}
          entries={[]}
          label="Week"
          onCreateAllDay={onCreate}
          onOpenDay={onOpen}
        />,
      );
      const all = [...document.querySelectorAll(selector)];
      // The first column header is the corner above the hours.
      const el = selector === '[role="gridcell"]' ? all[0] : all[1];
      if (el === undefined) throw new Error(selector);
      check(() => el, onCreate, onOpen, DATE);
      cleanup();
    }
  });

  it('opens at once from the keyboard, or with nothing to add', () => {
    const onOpen = vi.fn();
    view(<MonthGrid date={DATE} entries={[]} label="March" onOpenDay={onOpen} />);
    fireEvent.click(find(`[data-date="${DATE}"]`)(), { detail: 1 });
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.doubleClick(find(`[data-date="${DATE}"]`)());
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe('a finished entry', () => {
  it('keeps less of its colour, but not of its words', () => {
    const style = entryColorStyle(allDay('a', DATE, DATE, { color: 'yellow', shade: 'pale' }));
    expect(style).toMatchObject({
      '--entry-fill': 'color-mix(in oklab, var(--item-yellow-fill) 45%, var(--surface))',
      '--entry-text': 'var(--item-yellow-text)',
    });
  });
});
