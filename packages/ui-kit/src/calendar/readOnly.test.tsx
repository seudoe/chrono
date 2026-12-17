import type { IanaZone, PlainDate } from '@kalends/core';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarProvider } from './settings.js';
import { timedRange } from './model.js';
import { TimeGrid } from './TimeGrid.js';
import { EntryGlyphs } from './EntryParts.js';

const DATE = '2026-03-10' as PlainDate;
const ZONE = 'UTC' as IanaZone;
const HOUR = 3_600_000;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an entry an extension made', () => {
  it('is marked with its logo, or a puzzle piece without one', () => {
    const base = {
      id: 'round',
      title: 'Round',
      type: 'event' as const,
      managedBy: 'Contests',
      ...timedRange(0, HOUR, ZONE),
    };
    const withLogo = render(<EntryGlyphs entry={{ ...base, logo: 'data:image/png;base64,AA' }} />);
    expect(withLogo.container.querySelector('img')).not.toBeNull();
    cleanup();
    const without = render(<EntryGlyphs entry={base} />);
    expect(without.container.querySelector('img')).toBeNull();
    expect(without.container.querySelector('svg')).not.toBeNull();
  });
});

describe('a read-only entry', () => {
  for (const isReadOnly of [true, false]) {
    it(isReadOnly ? 'reports the attempt instead of moving' : 'moves as usual without it', () => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe = vi.fn();
          unobserve = vi.fn();
          disconnect = vi.fn();
        },
      );
      const start = Date.parse('2026-03-10T10:00:00Z');
      const entry = {
        id: 'round',
        title: 'Round',
        type: 'event' as const,
        isReadOnly,
        ...timedRange(start, start + HOUR, ZONE),
      };
      const onMove = vi.fn();
      const onReadOnlyAttempt = vi.fn();
      render(
        <CalendarProvider settings={{ zone: ZONE }}>
          <TimeGrid
            startDate={DATE}
            days={1}
            entries={[entry]}
            label="Day"
            onMove={onMove}
            onReadOnlyAttempt={onReadOnlyAttempt}
          />
        </CalendarProvider>,
      );
      const el = document.querySelector('[data-key="e:round@0"]');
      if (el === null) throw new Error('The entry was not drawn.');
      fireEvent.keyDown(el, { key: 'ArrowDown', altKey: true });
      expect(onMove).toHaveBeenCalledTimes(isReadOnly ? 0 : 1);
      expect(onReadOnlyAttempt).toHaveBeenCalledTimes(isReadOnly ? 1 : 0);
    });
  }
});
